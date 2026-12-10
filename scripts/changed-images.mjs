// Shared by webp.mjs and validate.mjs: which PNG sources need image work this run.
// The PNGs live in the sources repo (sources.mjs). Incremental: PNGs that git
// reports as new or modified there, plus PNGs whose WebP here is missing or
// older. Full (every PNG) when the image rules changed since the latest release
// tag, or with CHECK_ALL=1.

import { execFileSync } from "node:child_process";
import { existsSync, statSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sourcesDir, sourcesRoot, REPO_ROOT } from "./sources.mjs";

const ROOT = REPO_ROOT;
// Changing any of these can change what a PNG must pass or how it is encoded.
const RULES = ["scripts/webp.mjs", "scripts/validate.mjs", "scripts/changed-images.mjs", "scripts/sources.mjs", "scripts/backgrounds.mjs", "package-lock.json"];

const run = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/\n+$/, "");
const git = (...args) => run(ROOT, ...args);
const lines = (text) => text.split("\n").filter(Boolean);

function sourcePngs(dir) {
  const out = [];
  for (const folder of readdirSync(dir)) {
    const d = join(dir, folder);
    if (!statSync(d).isDirectory()) continue;
    for (const f of readdirSync(d)) if (f.endsWith(".png")) out.push(join(d, f));
  }
  return out;
}

// { full: boolean, reason: string, changed: Set<absolute png path inside <sources>/images> }
export function selectImages() {
  const src = sourcesDir();
  if (!src) return { full: false, base: "(no sources)", changed: new Set() };
  if (process.env.CHECK_ALL === "1") return { full: true, reason: "CHECK_ALL=1", changed: new Set() };
  let base;
  try {
    base = git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*");
    if (!base) throw new Error("no tag");
    const name = RULES.find((r) => git("diff", "--name-only", base, "--", r) || git("status", "--porcelain", "--", r));
    if (name) return { full: true, reason: `${name} changed since ${base}`, changed: new Set() };
  } catch {
    return { full: true, reason: "no release tag to compare with", changed: new Set() };
  }
  const changed = new Set();
  const root = sourcesRoot();
  try {
    // -uall lists each untracked file, not just its folder.
    for (const l of lines(run(root, "status", "--porcelain", "-uall", "--", "images"))) {
      const p = l.slice(3).replace(/^"|"$/g, "");
      if (p.endsWith(".png") && !l.startsWith(" D") && !l.startsWith("D ")) changed.add(join(root, p));
    }
  } catch {
    // the sources are not a git repo: only the mtime rule applies
  }
  for (const png of sourcePngs(src)) {
    const webp = join(ROOT, "images", png.slice(src.length + 1).replace(/\.png$/, ".webp"));
    if (!existsSync(webp) || statSync(webp).mtimeMs < statSync(png).mtimeMs) changed.add(png);
  }
  return { full: false, base, changed };
}

// Runs fn over items with up to `size` in flight; results keep the input order.
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
