// Where the PNG sources live: a separate repo with the same images/<id>/ layout.
// CATALOG_SOURCES (absolute path) wins; otherwise the sibling folder
// ../mocked-product-catalog-sources. CATALOG_SOURCES=none, a path that does not
// exist, or no sibling folder means "no sources" mode (the committed WebPs are
// the only images in this repo).

import { existsSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Root of the sources repo, or null.
export function sourcesRoot() {
  const env = process.env.CATALOG_SOURCES;
  if (env === "none") return null;
  const root = env ? resolve(env) : join(REPO_ROOT, "..", "mocked-product-catalog-sources");
  return existsSync(join(root, "images")) && statSync(join(root, "images")).isDirectory() ? root : null;
}

// <sources>/images, or null in "no sources" mode.
export function sourcesDir() {
  const root = sourcesRoot();
  return root ? join(root, "images") : null;
}
