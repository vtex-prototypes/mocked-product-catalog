#!/usr/bin/env node
// Tests loader.js against the local catalog.json, with fetch stubbed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCatalog } from "../loader.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://catalog.test/v/";
// The tests count warnings, so they run on the catalog without the deprecations
// it carries today. Each test adds the ones it needs.
const source = JSON.parse(readFileSync(join(ROOT, "catalog.json"), "utf8"));
for (const product of source.products) {
  delete product.deprecated;
  for (const variant of product.variants) delete variant.deprecated;
}
const raw = JSON.stringify(source);

const CDN = "https://cdn.jsdelivr.net/gh/vtex-prototypes/mocked-product-catalog";
const RESOLVE = "https://data.jsdelivr.com/v1/packages/gh/vtex-prototypes/mocked-product-catalog/resolved?specifier=";
const routes = new Map([[`${BASE}catalog.json`, raw]]);
const resolved = (version) => JSON.stringify({ version });

globalThis.fetch = async (url) => {
  if (!routes.has(url)) throw new Error(`unexpected fetch ${url}`);
  return new Response(routes.get(url), { status: 200 });
};
const tick = () => new Promise((r) => setTimeout(r, 0));

const warnings = [];
console.warn = (msg) => warnings.push(msg);
const load = (opts) => loadCatalog({ base: BASE, ...opts });

const product = source.products.find((p) => p.variants.length > 1);
const other = product.variants.find((v) => v.id !== product.defaultVariantId);
const def = product.variants.find((v) => v.id === product.defaultVariantId);
const rootWith = (n) => source.categories.filter((c) => c.parent === null).find((r) => {
  const ids = new Set(source.categories.filter((c) => c.id === r.id || c.parent === r.id).map((c) => c.id));
  return (source.products.filter((p) => ids.has(p.categoryId)).length > 0) === (n > 0);
});

test("photo src is an absolute URL on the loaded version", async () => {
  const { products } = await load();
  const src = products[0].variants[0].images[0].src["#ffffff"];
  assert.ok(src.startsWith(`${BASE}images/`), src);
});

test("a root category includes its subcategories", async () => {
  const root = rootWith(1);
  const { products } = await load({ categories: [root.id] });
  assert.ok(products.length > 0);
  assert.ok(products.every((p) => p.categoryId === root.id || source.categories.find((c) => c.id === p.categoryId).parent === root.id));
});

test("a category with no published products fails loudly", async () => {
  const empty = rootWith(0);
  if (!empty) return;
  await assert.rejects(load({ categories: [empty.id] }), /no published products/);
});

test("an unknown category fails loudly", async () => {
  await assert.rejects(load({ categories: ["does-not-exist"] }), /unknown category/);
});

test("variant overrides merge, and the card fields follow the default variant", async () => {
  const { products } = await load({
    overrides: {
      products: {
        [product.id]: {
          variants: {
            [product.defaultVariantId]: { price: { BRL: 1.5 }, availability: "out_of_stock" },
          },
        },
      },
    },
  });
  const p = products.find((x) => x.id === product.id);
  const d = p.variants.find((v) => v.id === product.defaultVariantId);
  assert.equal(d.price.BRL, 1.5);
  assert.equal(d.price.USD, def.price.USD);
  assert.equal(p.price.BRL, 1.5);
  assert.equal(p.availability, "out_of_stock");
  assert.deepEqual(p.variants.find((v) => v.id === other.id).price, other.price);
});

test("overrides that point at missing ids warn instead of breaking", async () => {
  warnings.length = 0;
  const { products } = await load({
    overrides: { products: { gone: { name: { en: "x" } }, [product.id]: { variants: { gone: {} } } }, remove: ["gone"] },
  });
  assert.equal(products.length, source.products.length);
  assert.equal(warnings.length, 3);
});

test("remove and add change only this prototype's view", async () => {
  const local = { ...structuredClone(product), id: "local-thing" };
  const first = await load({ overrides: { remove: [product.id], add: [local] } });
  assert.ok(!first.products.some((p) => p.id === product.id));
  assert.ok(first.products.find((p) => p.id === "local-thing").local);

  const second = await load();
  assert.ok(second.products.some((p) => p.id === product.id));
  assert.ok(!second.products.some((p) => p.id === "local-thing"));
});

test("products narrows to the listed ids", async () => {
  const { products } = await load({ products: [product.id] });
  assert.deepEqual(products.map((p) => p.id), [product.id]);
});

test("deprecated products and variants warn with their replacement", async () => {
  const [first, second] = source.products;
  const withDeprecations = structuredClone(source);
  withDeprecations.products[0].deprecated = { reason: "Merged into another listing.", replacedBy: second.id };
  const v = withDeprecations.products[1].variants.find((x) => x.id !== second.defaultVariantId);
  v.deprecated = { reason: "This color is discontinued." };
  const base = "https://catalog.test/deprecated/";
  routes.set(`${base}catalog.json`, JSON.stringify(withDeprecations));

  warnings.length = 0;
  await loadCatalog({ base });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], new RegExp(`product "${first.id}" is deprecated.*Use "${second.id}"`));
  assert.match(warnings[1], new RegExp(`variant "${second.id}/${v.id}" is deprecated`));

  warnings.length = 0;
  await loadCatalog({ base, overrides: { remove: [first.id] } });
  assert.equal(warnings.length, 1, "removing a deprecated product in the prototype silences it");
});

test("a range resolves to one exact release, and the same major does not warn", async () => {
  routes.set(`${RESOLVE}1`, resolved("1.2.0"));
  routes.set(`${RESOLVE}latest`, resolved("1.3.0"));
  routes.set(`${CDN}@1.2.0/catalog.json`, raw);
  warnings.length = 0;
  const { base, version, products } = await loadCatalog({ base: `${CDN}@1/` });
  await tick();
  assert.equal(version, "1.2.0");
  assert.equal(base, `${CDN}@1.2.0/`);
  assert.ok(products[0].variants[0].images[0].src["#ffffff"].startsWith(`${CDN}@1.2.0/images/`));
  assert.equal(warnings.length, 0);
});

test("a newer major release warns once, without blocking the load", async () => {
  routes.set(`${RESOLVE}latest`, resolved("2.0.1"));
  warnings.length = 0;
  await loadCatalog({ base: `${CDN}@1.2.0/` });
  await tick();
  await loadCatalog({ base: `${CDN}@1.2.0/` });
  await tick();
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /v2\.0\.1 is out.*v1\.2\.0.*releases\/tag\/v2\.0\.0/);
});

test("every variant says how it is sold, and the product mirrors the default", async () => {
  const { products } = await load();
  for (const p of products) {
    assert.ok(p.unit?.name?.en?.one, `${p.id} has no unit`);
    for (const v of p.variants) assert.ok(v.unit?.id, `${p.id}/${v.id} has no unit`);
    assert.equal(p.unit.id, p.variants.find((v) => v.id === p.defaultVariantId).unit.id);
  }
});

test("an override of unitId reaches the variants, and a variant can be sold differently", async () => {
  const { products } = await load({
    products: [product.id],
    overrides: { products: { [product.id]: { unitId: "can", variants: { [other.id]: { unitId: "bucket" } } } } },
  });
  const p = products[0];
  assert.equal(p.unitId, "can");
  assert.equal(p.variants.find((v) => v.id === def.id).unit.id, "can");
  assert.equal(p.variants.find((v) => v.id === other.id).unit.id, "bucket");
  assert.equal(p.unit.name["pt-BR"].other, "latas");
});

test("every photo says what it shows and how it is styled, and the first is a clean product", async () => {
  const { products } = await load();
  for (const p of products) for (const v of p.variants) {
    assert.deepEqual([v.images[0].shows, v.images[0].styling], ["product", "clean"], `${p.id}/${v.id}`);
    for (const img of v.images) {
      assert.ok(["product", "detail", "application"].includes(img.shows), `${p.id}/${v.id}`);
      assert.ok(["clean", "styled"].includes(img.styling), `${p.id}/${v.id}`);
      const keys = Object.keys(img.src);
      if (img.styling === "styled") assert.deepEqual(keys, ["original"]);
      else assert.deepEqual(keys, ["#ffffff", "#f5f5f5"]);
    }
  }
});

test("a styled photo gets an absolute URL too", async () => {
  const styled = structuredClone(source);
  const v = styled.products[0].variants[0];
  v.images.push({ alt: { en: "x", "pt-BR": "x" }, shows: "product", styling: "styled", width: 960, height: 1180, src: { original: "images/x/a-styled.webp" } });
  routes.set(`${BASE}styled/catalog.json`, JSON.stringify(styled));
  const { products } = await loadCatalog({ base: `${BASE}styled/` });
  assert.equal(products[0].variants[0].images.at(-1).src.original, `${BASE}styled/images/x/a-styled.webp`);
});
