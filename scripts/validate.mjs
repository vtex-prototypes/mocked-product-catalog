#!/usr/bin/env node
// Validates every product in products/*.json and its images:
//   metadata shape, category, price, image files, 1024x1024,
//   and a true-white (#FFFFFF-ish) background along the edges.
// Metadata and file checks cover everything every run. With the PNG sources
// available (sources.mjs), their pixels are decoded for PNGs changed since the
// last release (all of them when the image rules changed, or with CHECK_ALL=1).
// Without them, the committed WebPs are checked for existence and 1024x1024.
// Also validates drafts/*.json (imported photos waiting to be promoted).
// Usage: node scripts/validate.mjs [id ...]
// Exits 1 on any error. Warnings do not fail the run.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cpus } from "node:os";
import sharp from "sharp";
import { selectImages, pool } from "./changed-images.mjs";
import { sourcesDir } from "./sources.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCTS_DIR = join(ROOT, "products");
const IMAGES_DIR = join(ROOT, "images");
const SOURCES = sourcesDir(); // <sources>/images, or null
const webpJobs = []; // { label, path } photos checked as WebP when there are no sources
const DRAFTS_DIR = join(ROOT, "drafts");

const IMAGE_SIZE = 1024;
const BORDER_RING = 16; // px ring along the edges that must be the declared background
const MAX_BORDER_OFF = 0.002; // 0.2% of ring pixels may miss
// Every photo ships on both of these. #ffffff must be near-pure white.
// #f5f5f5 is painted from the white file, so the ring should be exactly 245.
const BACKGROUNDS = {
  "#ffffff": (r, g, b) => r >= 248 && g >= 248 && b >= 248,
  "#f5f5f5": (r, g, b) => Math.abs(r - 245) <= 4 && Math.abs(g - 245) <= 4 && Math.abs(b - 245) <= 4,
};

const LOCALES = ["en", "pt-BR"]; // every human-readable string must exist in all of these
const CURRENCIES = ["BRL", "USD"]; // every price must exist in all of these
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AVAILABILITY = new Set(["in_stock", "low_stock", "out_of_stock"]);
const MIN_NAME_LENGTH = 60; // marketplace-style long names, so prototypes see realistic wrapping
const MIN_DESCRIPTION_LENGTH = 80;

const errors = [];
const imageJobs = []; // { label, path, background }, decoded after the sync pass
const warnings = [];
const err = (id, msg) => errors.push(`${id}: ${msg}`);
const warn = (id, msg) => warnings.push(`${id}: ${msg}`);

// { "en": "...", "pt-BR": "..." } with every locale present and non-empty.
function checkLocalized(id, field, value, minLength = 1) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return err(id, `"${field}" must be an object with keys ${LOCALES.join(", ")}`);
  for (const loc of LOCALES) {
    const s = value[loc];
    if (typeof s !== "string" || s.trim().length < minLength) err(id, `"${field}.${loc}" must be a string with at least ${minLength} characters`);
  }
  for (const k of Object.keys(value)) if (!LOCALES.includes(k)) err(id, `"${field}" has unknown locale "${k}"`);
}

// { "en": [...], "pt-BR": [...] } arrays of strings.
function checkLocalizedList(id, field, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return err(id, `"${field}" must be an object with keys ${LOCALES.join(", ")}`);
  for (const loc of LOCALES) {
    const a = value[loc];
    if (!Array.isArray(a) || a.length === 0 || a.some((t) => typeof t !== "string" || !t.trim())) err(id, `"${field}.${loc}" must be a non-empty array of strings`);
  }
}

// { "BRL": 89.9, "USD": 19.99 } with every currency present and positive.
function checkMoney(id, field, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return err(id, `"${field}" must be an object with keys ${CURRENCIES.join(", ")}`);
  for (const cur of CURRENCIES) {
    if (typeof value[cur] !== "number" || !(value[cur] > 0)) err(id, `"${field}.${cur}" must be a positive number`);
  }
  for (const k of Object.keys(value)) if (!CURRENCIES.includes(k)) err(id, `"${field}" has unknown currency "${k}"`);
}

// { "reason": "...", "replacedBy": "id" }. Returns replacedBy, or undefined.
function checkDeprecated(id, label, value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return err(id, `${label}"deprecated" must be an object with a "reason"`);
  if (typeof value.reason !== "string" || value.reason.trim().length < 10) err(id, `${label}"deprecated.reason" must say why, in at least 10 characters`);
  for (const k of Object.keys(value)) if (k !== "reason" && k !== "replacedBy") err(id, `${label}"deprecated" has unknown key "${k}"`);
  if (value.replacedBy !== undefined && typeof value.replacedBy !== "string") err(id, `${label}"deprecated.replacedBy" must be an id`);
  return value.replacedBy;
}
const deprecatedProducts = new Map(); // id -> replacedBy

const categories = JSON.parse(readFileSync(join(ROOT, "categories.json"), "utf8"));
const categoryIds = new Set(categories.map((c) => c.id));
const brands = JSON.parse(readFileSync(join(ROOT, "brands.json"), "utf8"));
const brandIds = new Set();
for (const b of brands) {
  if (!SLUG.test(b.id ?? "")) err("brands.json", `brand id "${b.id}" must be a kebab-case slug`);
  if (brandIds.has(b.id)) err("brands.json", `duplicate brand "${b.id}"`);
  brandIds.add(b.id);
  checkLocalized(`brands.json/${b.id}`, "name", b.name, 2);
}
const specifications = JSON.parse(readFileSync(join(ROOT, "specifications.json"), "utf8"));
const specById = new Map();
for (const spec of specifications) {
  if (!SLUG.test(spec.id ?? "")) { err("specifications.json", `specification id "${spec.id}" must be a kebab-case slug`); continue; }
  if (specById.has(spec.id)) err("specifications.json", `duplicate specification "${spec.id}"`);
  checkLocalized(`specifications.json/${spec.id}`, "name", spec.name, 2);
  const values = new Map();
  if (!Array.isArray(spec.values) || spec.values.length === 0) err(`specifications.json/${spec.id}`, "needs values");
  else for (const value of spec.values) {
    if (!SLUG.test(value.id ?? "")) { err(`specifications.json/${spec.id}`, `value id "${value.id}" must be a kebab-case slug`); continue; }
    if (values.has(value.id)) err(`specifications.json/${spec.id}`, `duplicate value "${value.id}"`);
    checkLocalized(`specifications.json/${spec.id}/${value.id}`, "name", value.name, 1);
    values.set(value.id, value);
  }
  specById.set(spec.id, values);
}
// How things are sold: one price buys one of these, and the quantity counts them.
const UNIT_KINDS = new Set(["count", "area"]);
const units = JSON.parse(readFileSync(join(ROOT, "units.json"), "utf8"));
const unitIds = new Set();
for (const u of units) {
  const label = `units.json/${u.id}`;
  if (!SLUG.test(u.id ?? "")) { err("units.json", `unit id "${u.id}" must be a kebab-case slug`); continue; }
  if (unitIds.has(u.id)) err("units.json", `duplicate unit "${u.id}"`);
  unitIds.add(u.id);
  if (!UNIT_KINDS.has(u.kind)) err(label, `"kind" must be one of ${[...UNIT_KINDS].join(", ")}`);
  if (!u.name || typeof u.name !== "object") { err(label, `"name" must have ${LOCALES.join(", ")}, each with "one" and "other"`); continue; }
  for (const loc of LOCALES) {
    for (const form of ["one", "other"]) {
      if (typeof u.name[loc]?.[form] !== "string" || !u.name[loc][form].trim()) err(label, `"name.${loc}.${form}" must be a string`);
    }
  }
}
if (!unitIds.has("unit")) err("units.json", `needs the default unit "unit", for products that leave unitId out`);
for (const c of categories) {
  if (!SLUG.test(c.id ?? "")) err(`categories.json`, `category id "${c.id}" must be a kebab-case slug`);
  checkLocalized(`categories.json/${c.id}`, "name", c.name, 2);
  if (c.parent !== null && !categoryIds.has(c.parent)) err(`categories.json/${c.id}`, `unknown parent "${c.parent}"`);
}

function validateProduct(file) {
  const id = file.replace(/\.json$/, "");
  let p;
  try {
    p = JSON.parse(readFileSync(join(PRODUCTS_DIR, file), "utf8"));
  } catch (e) {
    return err(id, `invalid JSON (${e.message})`);
  }

  if (p.id !== id) err(id, `"id" must equal the filename ("${p.id}")`);
  if (!SLUG.test(id)) err(id, `id must be a kebab-case slug`);
  if (p.brand !== undefined) err(id, `use "brandId" from brands.json instead of "brand"`);
  if (p.brandId !== undefined && !brandIds.has(p.brandId)) err(id, `unknown brandId "${p.brandId}" (see brands.json)`);
  if (p.specifications !== undefined) {
    if (!Array.isArray(p.specifications)) err(id, `"specifications" must be an array`);
    else {
      const seen = new Set();
      for (const spec of p.specifications) {
        const values = specById.get(spec?.id);
        if (!values) { err(id, `unknown specification "${spec?.id}" (see specifications.json)`); continue; }
        if (!values.has(spec.valueId)) err(id, `specification "${spec.id}" has no value "${spec.valueId}"`);
        const key = `${spec.id}:${spec.valueId}`;
        if (seen.has(key)) err(id, `specification "${spec.id}" repeats value "${spec.valueId}"`);
        seen.add(key);
      }
    }
  }
  if (!categoryIds.has(p.categoryId)) err(id, `unknown categoryId "${p.categoryId}" (see categories.json)`);
  if (p.unitId !== undefined && !unitIds.has(p.unitId)) err(id, `unknown unitId "${p.unitId}" (see units.json)`);
  if (p.deprecated !== undefined) {
    const replacedBy = checkDeprecated(id, "", p.deprecated);
    deprecatedProducts.set(id, replacedBy);
    if (replacedBy === id) err(id, `"deprecated.replacedBy" cannot point at the product itself`);
    else if (replacedBy !== undefined && !productIds.has(replacedBy)) err(id, `"deprecated.replacedBy" "${replacedBy}" is not a product`);
  }
  checkLocalized(id, "name", p.name, MIN_NAME_LENGTH);
  checkLocalized(id, "description", p.description, MIN_DESCRIPTION_LENGTH);

  checkMoney(id, "price", p.price);
  if (p.listPrice !== undefined) {
    checkMoney(id, "listPrice", p.listPrice);
    if (p.price && typeof p.price === "object" && p.listPrice && typeof p.listPrice === "object") {
      for (const cur of CURRENCIES) {
        if (typeof p.listPrice[cur] === "number" && typeof p.price[cur] === "number" && p.listPrice[cur] <= p.price[cur]) {
          err(id, `"listPrice.${cur}" must be greater than price.${cur} (it is the pre-discount price)`);
        }
      }
    }
  }
  if (!AVAILABILITY.has(p.availability)) err(id, `"availability" must be one of ${[...AVAILABILITY].join(", ")}`);
  checkLocalizedList(id, "tags", p.tags);

  const dir = join(IMAGES_DIR, id);
  if (!existsSync(dir)) err(id, `missing images folder images/${id}/`);
  const listed = validateVariants(id, p, dir);
  if (existsSync(dir) && listed) {
    for (const f of readdirSync(dir)) {
      if (f.startsWith(".")) continue;
      if (!listed.has(f)) warn(id, `images/${id}/${f} exists but is not used by any variant`);
    }
  }
}

// Names a shopper reads. The option names the dimension (Rating, Gauge) and each value only the
// answer (20 A, 2.5 mm²). A value that repeats the option, a placeholder, a generic option name,
// a repeated value or a long one is how "20 Amp Rating" and "Standard | Alternate" got in.
const fold = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const nameWords = (text) => fold(text).split(/[^a-z0-9]+/).filter((word) => word.length > 2);
const GENERIC_OPTION_NAME = /^(options?|variants?|variations?|choices?|selection|default|other|opcao|opcoes|variantes?|variacao|escolha|selecao|padrao|outro)$/;
const PLACEHOLDER_VALUE = /\b(original|alternate|alternative|option|variant|default|tbd|alternativa|opcao|variante)\b/;
const MAX_VALUE_LENGTH = 30;

function checkOptionNaming(id, opt) {
  if (opt.specificationId) return; // the label comes from specifications.json
  for (const locale of LOCALES) {
    const optionName = opt.name?.[locale];
    if (typeof optionName !== "string") continue;
    if (GENERIC_OPTION_NAME.test(fold(optionName).trim())) {
      err(id, `option "${opt.id}" is named "${optionName}" (${locale}). Name the dimension it stands for, like Rating, Gauge or Kit size (AGENTS.md, "Naming options and values")`);
    }
    const optionWords = new Set(nameWords(optionName));
    const seen = new Set();
    for (const value of opt.values ?? []) {
      const valueName = value?.name?.[locale];
      if (typeof valueName !== "string") continue;
      const where = `option "${opt.id}" value "${value.id}" (${locale}) "${valueName}"`;
      if (PLACEHOLDER_VALUE.test(fold(valueName))) err(id, `${where} reads as a placeholder. Name what the choice is, with its real measure (AGENTS.md, "Naming options and values")`);
      if (nameWords(valueName).some((word) => optionWords.has(word))) err(id, `${where} repeats the option's name "${optionName}". The option already says it, so name only the answer (for example "20 A", not "20 Amp Rating")`);
      if (valueName.length > MAX_VALUE_LENGTH) err(id, `${where} is longer than ${MAX_VALUE_LENGTH} characters. A chip names the choice; the detail goes in the description`);
      if (seen.has(fold(valueName))) err(id, `option "${opt.id}" repeats the value name "${valueName}" (${locale})`);
      seen.add(fold(valueName));
    }
  }
}

// Options (color, size, …) and one entry per combination that is actually sold.
// Returns the set of image filenames referenced, or null if variants are missing.
function validateVariants(id, p, dir) {
  if (!Array.isArray(p.options) || p.options.length === 0) {
    err(id, `"options" must list at least one axis the shopper picks, such as color, size or volume`);
    return null;
  }
  const optionValues = new Map();
  const seenOptions = new Set();
  for (const opt of p.options) {
    if (!opt || !SLUG.test(opt.id ?? "")) { err(id, `option id "${opt?.id}" must be a kebab-case slug`); continue; }
    if (seenOptions.has(opt.id)) err(id, `duplicate option "${opt.id}"`);
    seenOptions.add(opt.id);
    const shared = opt.specificationId ? specById.get(opt.specificationId) : null;
    if (opt.specificationId && !shared) err(id, `option "${opt.id}" points at unknown specification "${opt.specificationId}"`);
    if (shared) {
      if (opt.name !== undefined) err(id, `option "${opt.id}" takes its name from specification "${opt.specificationId}", so drop "name"`);
    } else checkLocalized(id, `options.${opt.id}.name`, opt.name, 2);
    if (!Array.isArray(opt.values) || opt.values.length === 0) { err(id, `option "${opt.id}" needs values`); continue; }
    const ids = new Set();
    for (const value of opt.values) {
      if (!value || !SLUG.test(value.id ?? "")) { err(id, `option "${opt.id}" has an invalid value id`); continue; }
      if (ids.has(value.id)) err(id, `option "${opt.id}" repeats value "${value.id}"`);
      ids.add(value.id);
      if (value.valueId !== undefined) {
        if (!shared) err(id, `option "${opt.id}" value "${value.id}" has a valueId but the option has no specificationId`);
        else if (!shared.has(value.valueId)) err(id, `option "${opt.id}" valueId "${value.valueId}" is not a value of "${opt.specificationId}"`);
        if (value.name !== undefined) err(id, `option "${opt.id}" value "${value.id}" takes its name from the specification, so drop "name"`);
      } else checkLocalized(id, `options.${opt.id}.${value.id}.name`, value.name, 1);
      if (opt.id === "color" && !/^#[0-9A-Fa-f]{6}$/.test(value.hex ?? "")) {
        err(id, `color "${value.id}" needs a "hex" swatch like "#8FA58A"`);
      }
    }
    optionValues.set(opt.id, ids);
    // A deprecated product keeps its old names until it is removed in the next major release.
    if (!p.deprecated) checkOptionNaming(id, opt);
  }

  if (!Array.isArray(p.variants) || p.variants.length === 0) {
    err(id, `"variants" must list the combinations you actually sell`);
    return null;
  }
  const variantIds = new Set();
  const listed = new Set();
  for (const v of p.variants) {
    const label = `variant ${v?.id ?? "?"}`;
    if (!v || !SLUG.test(v.id ?? "")) { err(id, `${label} id must be a kebab-case slug`); continue; }
    if (variantIds.has(v.id)) err(id, `duplicate variant "${v.id}"`);
    variantIds.add(v.id);
    if (typeof v.sku !== "string" || !v.sku.trim()) err(id, `${label} needs a "sku"`);
    if (v.unitId !== undefined) {
      if (!unitIds.has(v.unitId)) err(id, `${label} has unknown unitId "${v.unitId}" (see units.json)`);
      else if (v.unitId === (p.unitId ?? "unit")) err(id, `${label} unitId "${v.unitId}" is already the product's; set it on a variant only when that variant is sold differently`);
    }
    for (const [optId, values] of optionValues) {
      const chosen = v.options?.[optId];
      if (!values.has(chosen)) err(id, `${label} options.${optId} "${chosen ?? ""}" is not one of ${[...values].join(", ")}`);
    }
    checkMoney(id, `${label}.price`, v.price);
    if (v.listPrice !== undefined) {
      checkMoney(id, `${label}.listPrice`, v.listPrice);
      if (v.price && v.listPrice) {
        for (const cur of CURRENCIES) {
          if (typeof v.listPrice[cur] === "number" && typeof v.price[cur] === "number" && v.listPrice[cur] <= v.price[cur]) {
            err(id, `${label} listPrice.${cur} must be greater than price.${cur}`);
          }
        }
      }
    }
    if (!AVAILABILITY.has(v.availability)) err(id, `${label} availability is invalid`);
    checkDeprecated(id, `${label} `, v.deprecated);
    for (const file of validateGallery(id, label, v.images, dir, p)) listed.add(file);
  }
  for (const v of p.variants) {
    const replacedBy = v?.deprecated?.replacedBy;
    if (replacedBy === undefined) continue;
    const target = p.variants.find((x) => x?.id === replacedBy);
    if (replacedBy === v.id) err(id, `variant ${v.id} "deprecated.replacedBy" cannot point at itself`);
    else if (!target) err(id, `variant ${v.id} "deprecated.replacedBy" "${replacedBy}" is not a variant of this product`);
    else if (target.deprecated) err(id, `variant ${v.id} is replaced by "${replacedBy}", which is deprecated too`);
  }
  if (p.variants.find((v) => v?.id === p.defaultVariantId)?.deprecated) {
    err(id, `"defaultVariantId" points at a deprecated variant; pick one that stays`);
  }
  if (!variantIds.has(p.defaultVariantId)) err(id, `"defaultVariantId" "${p.defaultVariantId ?? ""}" does not match a variant`);
  else {
    const def = p.variants.find((v) => v.id === p.defaultVariantId);
    if (def && p.price && def.price) {
      for (const cur of CURRENCIES) {
        if (p.price[cur] !== def.price[cur]) err(id, `price.${cur} must match the default variant (${def.id})`);
      }
    }
    if (def && p.availability !== def.availability) err(id, `availability must match the default variant (${def.id})`);
  }
  return listed;
}

// Each photo is one object with alt text and two eixos: what it shows (product, detail, application)
// and how it is styled (clean, or styled). A clean photo has both background files; a styled one is
// a single WebP. The first photo of a variant is always the whole product, clean.
const SHOWS = new Set(["product", "detail", "application"]);
const STYLING = new Set(["clean", "styled"]);
const STYLED_MIN = 512; // px, each side
const STYLED_MAX = 2048;
const STYLED_MAX_RATIO = 2; // long side / short side
const shownBy = (file) => (/-application-white\.png$/.test(file) ? "application" : /-detail-white\.png$/.test(file) ? "detail" : "product");
const styledJobs = []; // { label, path, width, height }

function validateGallery(id, label, images, dir, p) {
  if (!Array.isArray(images) || images.length === 0) {
    err(id, `${label} needs at least one photo`);
    return [];
  }
  const files = [];
  images.forEach((img, i) => {
    const prefix = `${label} image ${i + 1}`;
    checkLocalized(id, `${prefix}.alt`, img?.alt, 3);
    const styling = img?.styling ?? "clean";
    if (!STYLING.has(styling)) return err(id, `${prefix} styling must be one of ${[...STYLING].join(", ")}`);
    if (img?.shows !== undefined && !SHOWS.has(img.shows)) return err(id, `${prefix} shows must be one of ${[...SHOWS].join(", ")}`);
    const shows = img?.shows ?? (styling === "clean" ? shownBy(img?.backgrounds?.["#ffffff"] ?? "") : undefined);
    if (i === 0 && (styling !== "clean" || shows !== "product")) {
      err(id, `${prefix} is the first photo of the variant, so it must be the whole product, clean (shows "product", styling "clean")`);
    }
    if (styling === "styled") return validateStyled(id, prefix, img, dir, p, files);
    for (const key of ["file", "width", "height"]) if (img[key] !== undefined) err(id, `${prefix} has "${key}", which is only for styled photos`);
    const bgs = img?.backgrounds;
    if (!bgs || typeof bgs !== "object" || Array.isArray(bgs)) {
      err(id, `${prefix} needs a "backgrounds" object with #ffffff and #f5f5f5`);
      return;
    }
    for (const key of Object.keys(BACKGROUNDS)) {
      const file = bgs[key];
      if (typeof file !== "string" || !/^[a-z0-9-]+\.png$/.test(file)) {
        err(id, `${prefix} backgrounds["${key}"] must be a png filename`);
        continue;
      }
      files.push(file);
      const webp = file.replace(/\.png$/, ".webp");
      files.push(webp);
      const webpPath = join(dir, webp);
      if (!existsSync(webpPath)) err(id, `missing file images/${id}/${webp} (run npm run webp)`);
      else webpJobs.push({ label: `${id}/${webp}`, path: webpPath });
      // The PNG is a source, not part of this repo. Only the white one exists there; gray is derived from it.
      if (SOURCES && key === "#ffffff") {
        const path = join(SOURCES, id, file);
        if (!existsSync(path)) err(id, `missing source ${file} in the PNG sources (images/${id}/${file})`);
        else imageJobs.push({ label: `${id}/${file}`, path, background: key });
      }
    }
    for (const key of Object.keys(bgs)) {
      if (!BACKGROUNDS[key]) err(id, `${prefix} has unknown background "${key}"`);
    }
  });
  return files;
}

// A styled photo: art-directed, one WebP, kept at its own proportion. Only for a fictional brand.
function validateStyled(id, prefix, img, dir, p, files) {
  if (p.brandId === undefined) err(id, `${prefix} is styled, which is only for products with a brandId (the label shows the fictional brand)`);
  if (img.shows === undefined) err(id, `${prefix} is styled, so it must say what it "shows" (product, detail or application)`);
  if (img.backgrounds !== undefined) err(id, `${prefix} is styled: drop "backgrounds". It is one WebP, with no white or #f5f5f5 version`);
  if (typeof img.file !== "string" || !/^[a-z0-9-]+-styled\.webp$/.test(img.file)) return err(id, `${prefix} "file" must be a WebP named <slug>-styled.webp`);
  for (const key of ["width", "height"]) {
    if (!Number.isInteger(img[key])) err(id, `${prefix} "${key}" must be the file's size in pixels`);
  }
  files.push(img.file);
  const path = join(dir, img.file);
  if (!existsSync(path)) return err(id, `missing file images/${id}/${img.file}`);
  styledJobs.push({ label: `${id}/${img.file}`, path, width: img.width, height: img.height });
}

// Size and shape of a styled WebP. Its content (brand name only, no real brand) is a human check.
async function validateStyledImage({ path, width, height }) {
  let meta;
  try {
    meta = await sharp(path).metadata();
  } catch (e) {
    return [`not a readable WebP (${e.message})`];
  }
  const problems = [];
  if (meta.format !== "webp") problems.push(`must be a WebP, got ${meta.format}`);
  if (meta.width !== width || meta.height !== height) problems.push(`"width" and "height" say ${width}x${height} but the file is ${meta.width}x${meta.height}`);
  const short = Math.min(meta.width, meta.height), long = Math.max(meta.width, meta.height);
  if (short < STYLED_MIN || long > STYLED_MAX) problems.push(`each side must be ${STYLED_MIN} to ${STYLED_MAX} px, got ${meta.width}x${meta.height}`);
  if (long / short > STYLED_MAX_RATIO) problems.push(`the proportion can be at most ${STYLED_MAX_RATIO}:1, got ${meta.width}x${meta.height}`);
  return problems;
}

// Pixel check of one PNG: size and the edge ring. Runs after the sync checks.
async function validateImage({ label, path, background }) {
  let data, w, h, channels;
  try {
    const out = await sharp(path).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    ({ data } = out);
    ({ width: w, height: h, channels } = out.info);
  } catch (e) {
    return `not a readable PNG (${e.message})`;
  }
  const problems = [];
  if (w !== IMAGE_SIZE || h !== IMAGE_SIZE) problems.push(`must be ${IMAGE_SIZE}x${IMAGE_SIZE}, got ${w}x${h}`);

  const matches = BACKGROUNDS[background];
  const ringRow = (y, x0, x1) => {
    let bad = 0;
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * channels;
      if (!matches(data[i], data[i + 1], data[i + 2])) bad++;
    }
    return bad;
  };
  let ring = 0, ringBad = 0;
  for (let y = 0; y < h; y++) {
    if (y < BORDER_RING || y >= h - BORDER_RING) {
      ring += w;
      ringBad += ringRow(y, 0, w);
    } else {
      const left = Math.min(BORDER_RING, w), right = Math.max(w - BORDER_RING, left);
      ring += left + (w - right);
      ringBad += ringRow(y, 0, left) + ringRow(y, right, w);
    }
  }
  if (ringBad / ring > MAX_BORDER_OFF) {
    problems.push(`edges are not ${background} (${((ringBad / ring) * 100).toFixed(1)}% of the outer ${BORDER_RING}px is off). Regenerate the photo with a pure flat white background instead of editing it.`);
  }

  // Shadows, tags and text are NOT detected automatically. Simple pixel
  // heuristics cannot tell a soft shadow from the body of a white product
  // (towel, pillow, sheets), so those remain a human check in the PR template.
  return problems;
}

// One photo, one product. Two products that are still sold and share a photo
// file are the same product: a size, pack, gauge, rating, model or intended use
// is an option with variants on ONE product, never a second product. Products
// marked deprecated are skipped, so a lookalike can be retired.
function checkSharedPhotos() {
  const owners = new Map(); // md5 of a white-background PNG -> ids of the products using it
  for (const f of allProducts) {
    const id = f.replace(/\.json$/, "");
    if (deprecatedProducts.has(id)) continue;
    let p;
    try {
      p = JSON.parse(readFileSync(join(PRODUCTS_DIR, f), "utf8"));
    } catch {
      continue;
    }
    const seen = new Set();
    for (const v of p.variants ?? []) {
      for (const img of v?.images ?? []) {
        const file = img?.backgrounds?.["#ffffff"];
        const path = typeof file !== "string" ? "" : SOURCES ? join(SOURCES, id, file) : join(IMAGES_DIR, id, file.replace(/\.png$/, ".webp"));
        if (!file || seen.has(file) || !existsSync(path)) continue;
        seen.add(file);
        const hash = createHash("md5").update(readFileSync(path)).digest("hex");
        if (!owners.has(hash)) owners.set(hash, new Set());
        owners.get(hash).add(id);
      }
    }
  }
  // Products often share several files (main shot, detail, application): one error per group.
  const reported = new Set();
  for (const ids of owners.values()) {
    if (ids.size < 2) continue;
    const list = [...ids].sort();
    if (reported.has(list.join())) continue;
    reported.add(list.join());
    err(
      list.join(" + "),
      `${list.length} products share the same photo. Separate products need photos that look different. A size, pack, gauge, rating, model or intended use is an option with variants on ONE product (AGENTS.md, "One product, many variants"): fold them into one product, or give each its own photo.`,
    );
  }
}

// Drafts are photos imported from the Figma board that are not compliant yet
// (off-white background, text, etc.). They only need an id, a category, a
// bilingual short name and the reference photo. Promoting one means deleting
// the draft and adding a product with regenerated images.
function validateDraft(file, productIds) {
  const id = file.replace(/\.json$/, "");
  const label = `drafts/${id}`;
  let d;
  try {
    d = JSON.parse(readFileSync(join(DRAFTS_DIR, file), "utf8"));
  } catch (e) {
    return err(label, `invalid JSON (${e.message})`);
  }
  if (d.id !== id) err(label, `"id" must equal the filename ("${d.id}")`);
  if (!SLUG.test(id)) err(label, `id must be a kebab-case slug`);
  if (productIds.has(id)) err(label, `a product with the same id exists; delete the draft once it is promoted`);
  if (!categoryIds.has(d.categoryId)) err(label, `unknown categoryId "${d.categoryId}" (see categories.json)`);
  checkLocalized(label, "name", d.name, 3);
  if (typeof d.photo !== "string" || !/^[a-z0-9-]+\.jpg$/.test(d.photo)) err(label, `"photo" must be a jpg filename`);
  else {
    const path = join(DRAFTS_DIR, d.photo);
    if (!existsSync(path)) err(label, `missing file drafts/${d.photo}`);
    else {
      const size = jpegSize(readFileSync(path));
      if (!size) err(label, `drafts/${d.photo} is not a readable JPEG`);
      else if (size.width !== IMAGE_SIZE || size.height !== IMAGE_SIZE) err(label, `drafts/${d.photo} must be ${IMAGE_SIZE}x${IMAGE_SIZE}, got ${size.width}x${size.height}`);
    }
  }
  if (d.figmaNode !== undefined && !/^\d+:\d+$/.test(d.figmaNode)) err(label, `"figmaNode" must look like "136:5642"`);
  if (d.notes !== undefined && typeof d.notes !== "string") err(label, `"notes" must be a string`);
}

// Reads width/height from the first SOF marker of a JPEG.
function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

const requested = process.argv.slice(2);
const allProducts = readdirSync(PRODUCTS_DIR).filter((f) => f.endsWith(".json"));
const files = allProducts.filter((f) => requested.length === 0 || requested.includes(f.replace(/\.json$/, "")));
const productIds = new Set(allProducts.map((f) => f.replace(/\.json$/, "")));
const draftFiles = existsSync(DRAFTS_DIR)
  ? readdirSync(DRAFTS_DIR).filter((f) => f.endsWith(".json")).filter((f) => requested.length === 0 || requested.includes(f.replace(/\.json$/, "")))
  : [];

if (files.length === 0 && draftFiles.length === 0) {
  console.error("Nothing to validate.");
  process.exit(1);
}

for (const f of files) validateProduct(f);
for (const [id, replacedBy] of deprecatedProducts) {
  if (deprecatedProducts.has(replacedBy)) err(id, `replaced by "${replacedBy}", which is deprecated too`);
}
if (requested.length === 0) checkSharedPhotos();
for (const f of draftFiles) validateDraft(f, productIds);
if (existsSync(DRAFTS_DIR) && requested.length === 0) {
  const used = new Set(draftFiles.map((f) => JSON.parse(readFileSync(join(DRAFTS_DIR, f), "utf8")).photo));
  for (const f of readdirSync(DRAFTS_DIR)) {
    if (f.endsWith(".jpg") && !used.has(f)) warn(`drafts/${f}`, `photo is not referenced by any draft`);
  }
}

// The same photo can back several variants: check each path+background once.
const unique = [...new Map(imageJobs.map((j) => [`${j.path}|${j.background}`, j])).values()];
if (!SOURCES) {
  const webps = [...new Map(webpJobs.map((j) => [j.path, j])).values()];
  console.log(`validate: no PNG sources, so pixels and edges were skipped; ${webps.length} WebP checked for existence and ${IMAGE_SIZE}x${IMAGE_SIZE}.`);
  const sizes = await pool(webps, cpus().length, async ({ path }) => {
    try {
      const m = await sharp(path).metadata();
      return m.format === "webp" && m.width === IMAGE_SIZE && m.height === IMAGE_SIZE ? null : `must be a ${IMAGE_SIZE}x${IMAGE_SIZE} WebP, got ${m.format} ${m.width}x${m.height}`;
    } catch (e) {
      return `not a readable WebP (${e.message})`;
    }
  });
  webps.forEach((job, i) => sizes[i] && err(job.label, sizes[i]));
}
const mode = selectImages();
const selected = mode.full ? unique : unique.filter((j) => mode.changed.has(j.path));
if (SOURCES) console.log(mode.full ? `validate: full pass (${mode.reason})` : `validate: ${selected.length} of ${unique.length} PNGs changed since ${mode.base}`);
const results = await pool(selected, cpus().length, validateImage);
selected.forEach((job, i) => {
  for (const msg of [].concat(results[i])) err(job.label, msg);
});

const styledResults = await pool(styledJobs, cpus().length, validateStyledImage);
styledJobs.forEach((job, i) => {
  for (const msg of styledResults[i]) err(job.label, msg);
});

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`error ${e}`);
console.log(`\n${files.length} product(s) and ${draftFiles.length} draft(s) checked, ${errors.length} error(s), ${warnings.length} warning(s).`);
process.exit(errors.length ? 1 : 0);
