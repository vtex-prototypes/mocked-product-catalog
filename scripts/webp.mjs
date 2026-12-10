#!/usr/bin/env node
// With the PNG sources available (see sources.mjs), writes a WebP into
// images/<id>/ for every PNG source that changed since the last release (all of
// them when the image rules changed, or with CHECK_ALL=1), and for any source
// whose WebP is missing. Each *-white.png also gets its *-gray.webp, painted in
// memory (backgrounds.mjs). Without the sources it does nothing: the committed
// WebPs are what prototypes load, via the src paths in catalog.json.

import { readdirSync, existsSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cpus } from "node:os";
import sharp from "sharp";
import { selectImages, pool } from "./changed-images.mjs";
import { sourcesDir, REPO_ROOT } from "./sources.mjs";
import { paintGray } from "./backgrounds.mjs";

const SRC = sourcesDir();
if (!SRC) {
  console.log("webp: no PNG sources (CATALOG_SOURCES or ../mocked-product-catalog-sources), so no WebP was encoded and none was removed.");
  process.exit(0);
}

const OUT = join(REPO_ROOT, "images");
const QUALITY = 82;
const encode = (input) => sharp(input).webp({ quality: QUALITY, effort: 4, smartSubsample: false, preset: "photo" });

const all = [];
for (const folder of readdirSync(SRC)) {
  const dir = join(SRC, folder);
  if (!statSync(dir).isDirectory()) continue;
  for (const file of readdirSync(dir)) if (file.endsWith(".png")) all.push(join(dir, file));
}

const outOf = (png) => join(OUT, png.slice(SRC.length + 1));
const webpOf = (png) => outOf(png).replace(/\.png$/, ".webp");
const grayOf = (png) => outOf(png).replace(/-white\.png$/, "-gray.webp");
const isWhite = (png) => png.endsWith("-white.png");

const mode = selectImages();
const missing = (png) => !existsSync(webpOf(png)) || (isWhite(png) && !existsSync(grayOf(png)));
const todo = all.filter((png) => mode.full || mode.changed.has(png) || missing(png));
console.log(mode.full ? `webp: full pass (${mode.reason})` : `webp: ${mode.changed.size} of ${all.length} PNGs changed since ${mode.base}`);

await pool(todo, cpus().length, async (png) => {
  const white = readFileSync(png);
  await encode(white).toFile(webpOf(png));
  if (isWhite(png)) writeFileSync(grayOf(png), await encode(paintGray(white)).toBuffer());
});

let pngBytes = 0;
let webpBytes = 0;
for (const png of todo) {
  pngBytes += statSync(png).size;
  webpBytes += statSync(webpOf(png)).size;
}

const saved = pngBytes === 0 ? 0 : (1 - webpBytes / pngBytes) * 100;
console.log(
  `${todo.length} PNG source(s) encoded this run at quality ${QUALITY}: ${(webpBytes / 1e6).toFixed(1)} MB of WebP from ${(pngBytes / 1e6).toFixed(1)} MB of PNG (${saved.toFixed(0)}% smaller), plus the gray twins.`,
);
