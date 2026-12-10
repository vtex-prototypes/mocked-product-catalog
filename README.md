# Mock Product Catalog

The standard mock product catalog for building realistic prototypes at VTEX. One data shape, one image spec, one place to get products from, so every prototype at VTEX speaks the same catalog and photos from different people look like they belong in the same store.

Categories live in `categories.json`, and a prototype picks the roots and subcategories it needs. The tree has roots for clothing and accessories, home and decor, grocery, electronics, and sports, but not every root has published products yet: [CONSUMING.md](CONSUMING.md#1-what-store-is-this) has the current count per root. A store that needs a different cut adds a root. Every published product has English and Brazilian Portuguese copy, prices in USD and BRL, a stock state, variants, and 1024×1024 photos on pure white (`#ffffff`) and on `#f5f5f5`, with no shadows and no text.

Public mock APIs (DummyJSON, Fake Store, Platzi) exist, but their photos don't match each other, their data has no variants, no localization and no stock states, and nobody at VTEX controls them. This repo sets the standard and keeps it: a product is only in `catalog.json` once it meets the spec below. Products that are not there yet live in `drafts/` with their original photo, so you can see the full breadth and pick what to promote.

## Use it in a prototype

You do not clone this repo. Send its link to the agent that is building your prototype:

> Use the products from https://github.com/vtex-prototypes/mocked-product-catalog. Follow its AGENTS.md.

Then answer the two questions the agent asks, which store the prototype emulates and which product information each screen shows. [CONSUMING.md](CONSUMING.md) is the list it works from.

That is the whole setup. The agent loads a released version of the catalog straight from a CDN, and nothing is copied into the prototype. Your prototype gets new products and fixes, but nothing it uses is ever removed or renamed under it. If it needs different data (a product out of stock, a shorter name for a test), that change lives in your prototype only, and no one else sees it. [Versions](CONSUMING.md#versions) and [Change data for one prototype](CONSUMING.md#change-data-for-one-prototype) have the details.

For the agent, this is what the load looks like:

```js
import { loadCatalog } from "https://cdn.jsdelivr.net/gh/vtex-prototypes/mocked-product-catalog@1/loader.js";

const { categories, products } = await loadCatalog({ categories: ["casa-decoracao"] });

const locale = "pt-BR"; // or "en"
const currency = "BRL"; // or "USD"
const background = "#f5f5f5"; // or "#ffffff"

const product = products.find((p) => p.id === "pillow");
const variant = product.variants.find((v) => v.id === product.defaultVariantId);

product.name[locale];
variant.price[currency];                              // 69.9
variant.images[0].src[background];                    // https://cdn.jsdelivr.net/gh/…@1.0.0/images/pillow/white-gray.webp

const sageQueen = product.variants.find((v) => v.options.color === "sage" && v.options.size === "queen");
sageQueen.availability;                               // "out_of_stock"
```

A product in `catalog.json` looks like this. Photos live on the variant, and every photo has both backgrounds. This is the built shape a prototype reads, not a source file: `npm run build` adds `src` and copies the `size` names from `specifications.json`. To write a file in `products/`, copy an existing one instead.

```json
{
  "id": "pillow",
  "brandId": "fio-puro",
  "categoryId": "casa-cama-mesa-banho",
  "defaultVariantId": "white-standard",
  "price": { "BRL": 69.9, "USD": 16.99 },
  "availability": "in_stock",
  "unitId": "unit",
  "unit": { "id": "unit", "kind": "count", "name": { "en": { "one": "unit", "other": "units" }, "pt-BR": { "one": "unidade", "other": "unidades" } } },
  "options": [
    {
      "id": "color",
      "name": { "en": "Color", "pt-BR": "Cor" },
      "values": [
        { "id": "white", "name": { "en": "White", "pt-BR": "Branco" }, "hex": "#F7F5F2" },
        { "id": "sage", "name": { "en": "Sage", "pt-BR": "Sálvia" }, "hex": "#A8BBA3" }
      ]
    },
    {
      "id": "size",
      "specificationId": "size",
      "name": { "en": "Size", "pt-BR": "Tamanho" },
      "values": [
        { "id": "standard", "valueId": "pillow-standard", "name": { "en": "Standard 20x28 in", "pt-BR": "Padrão 50x70 cm" } },
        { "id": "queen", "valueId": "pillow-queen", "name": { "en": "Queen 20x30 in", "pt-BR": "Queen 50x76 cm" } }
      ]
    }
  ],
  "variants": [
    {
      "id": "white-standard",
      "sku": "FP-PIL-WHT-STD",
      "options": { "color": "white", "size": "standard" },
      "price": { "BRL": 69.9, "USD": 16.99 },
      "availability": "in_stock",
      "images": [
        {
          "alt": { "en": "White rectangular bed pillow", "pt-BR": "Travesseiro branco retangular" },
          "backgrounds": { "#ffffff": "white-white.png", "#f5f5f5": "white-gray.png" },
          "src": {
            "#ffffff": "images/pillow/white-white.webp",
            "#f5f5f5": "images/pillow/white-gray.webp"
          }
        }
      ]
    }
  ]
}
```

Field notes:

- Every human-readable string (`name`, `description`, `tags`, `alt`, option and category `name`) is an object keyed by locale: `en` and `pt-BR`. Pick one at render time.
- Every price is an object keyed by currency: `BRL` and `USD`. USD values are plausible US retail prices, not conversions.
- `price` and `availability` on the product match the default variant, so a product card can render before a variant is chosen. The real numbers live on `variants`.
- Names are deliberately long (60+ characters), like real marketplace listings, so prototypes see real wrapping and truncation.
- `unitId` is how it is sold, from `units.json`: `can`, `bag`, `piece`, `area`… Leave it out for a single item (`unit`). A variant sold differently sets its own. `catalog.json` adds `unit`, with `kind` and the localized `one` and `other` names, on the product (from the default variant) and on every variant.
- `brandId` is optional and points at `brands.json`. `catalog.json` adds `brand` with the localized name. Leave it out when the product has no brand.
- `specifications` point at `specifications.json` by `id` and `valueId`. Material and capacity live there, so "cotton" is the same value on a towel and a sheet. `catalog.json` adds the localized `name` and `value`.
- `options` are the axes a shopper picks, and a product can have several. Color stays on the product and carries a `hex` swatch. A shared axis such as apparel size sets `specificationId` and each value's `valueId`, and the label comes from `specifications.json`. The pillow has color and size; a jacket has color and size; a bottle can have volume only.
- `variants` are the combinations you can buy. Each has its own `sku`, `price`, `availability` and photos. Variants that look the same share image files (every size of a navy jacket points at `navy-white.png`). Variants that look different get their own shot (a 500 ml bottle and a 1 L bottle, a 128 GB phone and a 256 GB phone).
- `listPrice` is only present when that variant is on sale. Render a strike-through when `listPrice[currency] > price[currency]`.
- `availability` is `in_stock`, `low_stock` or `out_of_stock`. Some variants are out of stock on purpose, so changing color or size can change the button.
- Every photo has two axes. `shows` says what is in it (`product`, `detail`, `application`) and `styling` says how it is shot (`clean`, `styled`). A clean photo has two backgrounds, `#ffffff` and `#f5f5f5`; a styled photo is [one WebP](#styled-photos) of a branded product, with `src.original` and its own `width` and `height`. `images[0]` of every variant is the main shot, always `product` and `clean`. The source files store the PNG filename; the PNG itself lives in the [sources repo](#0-clone-it-small). `src` is added in `catalog.json` and points at the WebP a prototype loads, relative to the repo root. `loadCatalog` turns it into an absolute URL on the release it loaded.
- `deprecated` appears on a product or variant that goes away in the next major release, with a `reason` and usually a `replacedBy` id. It is otherwise complete and still sells. The loader warns when a prototype uses it. See [Nothing disappears without a warning](CONSUMING.md#nothing-disappears-without-a-warning).
- `categories` is a flat tree. Each entry has a `parent` id, or `null` when it is a root. Read the roots from `categories.json`.

Schema of the source files in `products/`: [`schema/product.schema.json`](schema/product.schema.json). `scripts/validate.mjs` enforces it, plus the rules a schema can't express (references between files, image pixels, default-variant consistency).

## Drafts: the queue of products to promote

`drafts.json` lists every product that has a photo and a category but is not compliant yet. The photos come from the original Figma board; most of them have an off-white background, and a few have printed text or a dark background (see `notes`). Nothing in `drafts/` is in `catalog.json`. If a prototype needs one of these categories, promote the drafts first ([CONSUMING.md](CONSUMING.md#when-a-category-has-no-published-products) explains why not to use them directly).

```json
{
  "id": "hooded-puffer-jacket",
  "categoryId": "esportes-casacos",
  "name": { "en": "Hooded puffer jacket", "pt-BR": "Jaqueta puffer com capuz" },
  "photo": "hooded-puffer-jacket.jpg",
  "figmaNode": "136:5642",
  "src": "drafts/hooded-puffer-jacket.jpg"
}
```

Promoting a draft is the main way to contribute. Pick one, follow [Add a product](#add-a-product) keeping the draft's `id` and `categoryId`, regenerate the photo using the draft as the visual reference, and delete `drafts/<id>.json` and `drafts/<id>.jpg` in the same PR.

Drafts are also how new photos enter the repo. If you have a product idea but no compliant image yet, add a draft (id, category, bilingual short name, 1024×1024 JPEG) and someone can promote it later.

## Content and framework

A contribution is either content (what the catalog holds) or framework (how it works), and each PR is one or the other. [AGENTS.md](AGENTS.md#contribute) has the exact split and the order to merge them in.

## Add a product

You don't need to be an engineer. Ask the agent in your prototype to promote the drafts your category needs, or to add the product, and to open the PR here. It follows [AGENTS.md](AGENTS.md). The steps it takes are: generate an image, write a small JSON file, run one command, open a PR.

### 0. Clone it small

The history holds every PNG the catalog ever had, so a plain clone is about 3 GB. Clone without the old file contents instead; git downloads them only if you ask for an old commit:

```sh
git clone --filter=blob:none https://github.com/vtex-prototypes/mocked-product-catalog.git
```

That is about 250 MB. The PNG sources no longer live here. The repo holds only the WebPs a prototype loads; the `*-white.png` originals are in [`vtex-prototypes/mocked-product-catalog-sources`](https://github.com/vtex-prototypes/mocked-product-catalog-sources), with the same `images/<id>/` layout. You need that repo only to add or change a photo:

```sh
git clone --filter=blob:none https://github.com/vtex-prototypes/mocked-product-catalog-sources.git ../mocked-product-catalog-sources
```

Put it next to this repo (`../mocked-product-catalog-sources`), or point `CATALOG_SOURCES` at it. When it is there, `npm run check` encodes the WebPs, paints the `#f5f5f5` ones and checks the PNG pixels. When it is not, `npm run check` still passes: it checks the metadata and that every WebP exists, and skips the PNG work. Editing a product's text or prices does not need the sources.

### 1. Generate the image

Use any image model. This is the prompt that produced the current set. Replace the product in quotes and, when promoting a draft, attach the draft photo as the reference:

> Create a product image for a "cotton bath towel". The product is isolated on a pure flat white background (#FFFFFF). Absolutely no shadows: no drop shadow, no contact shadow, no soft gray under the product, no floor, no vignette. No text, labels, logos or brand tags. Clean e-commerce cutout look, square format.

Add this sentence too, so the object does not come out as a copy of a famous model: "Use a generic design that does not resemble any specific brand's product; avoid signature shapes, trims and details of well-known models."

#### With Figma

If you can edit files in Figma, your agent can generate the image there, through the Figma MCP server's `generate_image`. Each call spends Figma AI credits from the file's plan.

1. Pick a Design file you can edit to hold the images, or have the agent create one with `create_new_file`. Every image lands there as a new frame.
2. Call `generate_image` with that file's key, the prompt above, and `width` and `height` of 1024.
3. Download the full-size image from the `image.url` it returns and save it as `<slug>-white.png`. The model picks the closest size it supports, so resize it to exactly 1024×1024 when it differs.

`generate_image` takes text only: you cannot attach a reference photo. When you are promoting a draft or working from someone's photo, describe the object in the prompt instead: its shape and proportions, the material and color of each part, the color of what is inside, the finish. Put the result next to the reference and regenerate it when a shopper would not take them for the same product.

Rules the image has to meet:

| Rule | Checked by |
|---|---|
| PNG, exactly 1024×1024 | `npm run validate` |
| Background is true white at the edges (every channel ≥ 248) | `npm run validate` |
| No shadow or gray halo around the product | you, and the PR reviewer |
| No text, logos, tags or labels | you, and the PR reviewer |
| Fictional or generic product, no real brands | you, and the PR reviewer |
| Nothing in the design points to a real brand or model (a color alone is fine) | you, and the PR reviewer |

"White" means `#FFFFFF`, not "light". Many models output a warm `#F5F5F0` background that looks white in isolation but shows as a gray square on a white page. Only 9 of the 229 original Figma photos pass this check, which is why drafts exist. If the validator says the edges are off-white, re-prompt with "pure flat white background (#FFFFFF)" rather than editing the image. We tried cutting out backgrounds by hand and the results were worse than regenerating.

### 2. Add the files

```
products/<id>.json                    # this repo
images/<id>/<slug>-white.png          # the sources repo (see step 0), never this one
images/<id>/<slug>-white.webp         # this repo, written by npm run check
images/<id>/<slug>-gray.webp          # this repo, written by npm run check
```

`<id>` is a kebab-case slug in English (`bath-towel`, `air-mattress`). `<slug>` names the shot: `navy` when the color is what changes the picture, `500ml` when the volume does, `navy-back` for a second angle of the same variant. Copy an existing file in `products/` as a starting point. Generate the white PNG only and save it in the sources repo, at `images/<id>/<slug>-white.png`. `npm run check` writes `<slug>-white.webp` and paints the `#f5f5f5` twin straight into `<slug>-gray.webp`, from the same pixels (do not redraw the gray version), and points `catalog.json` at the WebPs. There is no `-gray.png`. Commit the WebPs here. Commit the PNG in the sources repo, and push it before this PR merges, so the original is never lost. The JSON keeps the `.png` names.

Content rules:

- **Both languages, always.** `name`, `description`, `tags` and every `alt` need an `en` and a `pt-BR` version. Write them as a native speaker would, not as literal translations (sizes in inches for `en`, centimeters for `pt-BR`).
- **Both currencies, always.** `price` (and `listPrice` if on sale) need `BRL` and `USD`. Use the price a real store would charge in each market rather than converting.
- **Long names.** Write the name the way a marketplace listing reads: the product, its size, material, color, and two or three selling points. Add a brand only when the product has one. Minimum 60 characters per language; the current set is 120–170. Short names make prototypes look fake and hide layout bugs.
- **Variants, not lookalike products.** A size, gauge, rating, model, pack, grade or color of the same object is a variant of one product. An intended use ("for slabs", "for wet areas") is neither a product nor a variant. Two products that are still sold can never share a photo: `npm run validate` fails. The full rule, with examples, is in [AGENTS.md](AGENTS.md#one-product-many-variants).
- **Option and value names.** The option names the dimension (`Rating`) and the value is only the answer (`20 A`, never "20 Amp Rating"). No placeholders such as `Original` or `Alternate`, no repeated or long values, real sizes instead of "Compact | Large". `npm run validate` checks it; the full rule is in [AGENTS.md](AGENTS.md#naming-options-and-values).
- **At least two variants, on whatever axes fit the product.** List them under `options` and sell each combination as a `variant`. Give a new photo to each combination that looks different, and reuse the files when it does not (sizes of the same jacket, for example). When one of the axes is color, give it two or more values with a `hex` swatch and a clearly different photo each. Color is optional: a bottle can vary by volume only.
- **Fictional brands, when you use one.** Add it to `brands.json` and set `brandId`. `Casa Norte`, `Fio Puro`, `Trilha Livre`, `Altitude` and `Ritmo` are already there. Never use a trademark or a real brand name, in the copy or in the photo, and never a design that reads as one brand's product, such as a phone shaped like an iPhone. A color alone is fine; the full rule is in [AGENTS.md](AGENTS.md).
- **Shared values go in `specifications.json`.** Reuse a material, size, or capacity instead of writing a near-copy on the product. Add a value there when none fits.
- If the category you need isn't in `categories.json`, add it there in the same PR, with both language names.

### 3. Check and build

Requires Node 20 or later.

```sh
npm install
npm run check
```

`check` validates every product and draft, rebuilds `catalog.json`, `drafts.json` and the coverage table in `CONSUMING.md`, and fails if the committed copies are stale. Commit the regenerated files together with yours. The image work (WebP encoding and pixel checks) needs the [sources repo](#0-clone-it-small); without it, `check` validates the committed WebPs only and says what it skipped. With it, the work covers the PNGs added, changed or without a current WebP; it covers every PNG when the image rules changed since the last release (`scripts/webp.mjs`, `scripts/validate.mjs`, `scripts/changed-images.mjs`, `scripts/sources.mjs`, `scripts/backgrounds.mjs` or `package-lock.json`). `CHECK_ALL=1 npm run check` forces a full pass.

### 4. Open a PR

The PR template has the visual checks the validator can't do (shadows, text, real brands) and the draft-promotion checklist. Before opening it, run `npm run check` and `npm run compat -- origin/main`. The second fails when the PR removes or renames something prototypes use, unless its title starts with `content!:` or `framework!:` (see [AGENTS.md](AGENTS.md#contribute)). GitHub Actions runs both on every PR once it is enabled for the repo; today the vtex-prototypes organization has it disabled. Merge with squash, then [release](#releasing).

## Styled photos

A clean photo is the isolated cutout every product has. A **styled** photo is art-directed: a set, a light, a shadow, the product's own label. A store that wants to look like a brand rather than a catalog shows it next to the clean one. It never replaces it: `images[0]` of every variant stays `shows: "product"`, `styling: "clean"`, because cards, carts and any prototype that does not care about styling depend on it.

```json
{
  "alt": { "en": "Glass lip oil in Mulberry on a linen cloth", "pt-BR": "Lip oil Mulberry sobre um pano de linho" },
  "shows": "product",
  "styling": "styled",
  "file": "mulberry-styled.webp",
  "width": 960,
  "height": 1180
}
```

| Rule | Clean | Styled |
|---|---|---|
| Allowed on | every product | products with a `brandId` only |
| Files | `<slug>-white.png` (sources repo), `<slug>-white.webp`, `<slug>-gray.webp` | one `<slug>-styled.webp` per photo; no PNG, no `#f5f5f5` twin |
| Size | 1024×1024 | its own proportion, up to 2:1; each side 512 to 2048 px; `width` and `height` in the JSON must match the file |
| Background, shadow | flat white (or `#f5f5f5`), no shadow | free |
| Text and label | none | only the fictional brand's name from `brands.json`, on the product |
| Real brands, or a design that reads as one | forbidden | forbidden |
| `shows` | optional, defaults to `product` (a `-application-white.png` or `-detail-white.png` file defaults to that) | required |

`npm run validate` checks the file name, the WebP, the size and proportion, the `brandId` and the first photo of each variant. That the label shows only the fictional brand is a human check, in the PR template. Export the WebP from the original; keep the original proportion instead of cropping to a square.

A variant can have as many styled photos as it needs, a main one that `shows` the product and any number of `detail` or `application` ones. Each is its own object in `images`, with its own slug (`mulberry-styled.webp`, `mulberry-texture-styled.webp`, `mulberry-hand-styled.webp`), after the clean `images[0]`.

## Add an extra image or a variant

Another angle of a shot you already have: add `<slug>-white.png` (for example `navy-back-white.png`) to the sources repo, run `npm run check`, and append a second object to that variant's `images` array, with both filenames (`<slug>-white.png` and `<slug>-gray.png`; the PNGs themselves live in the sources repo and the WebPs here).

A styled photo is appended the same way, as the object above, with its WebP in `images/<id>/` and no PNG.

A new option value: add it under `options`, then add one variant per combination that uses it. Generate `<slug>-white.png` when the new combination looks different. A new size of a garment usually reuses the existing photos and only changes `price` and `sku`.

## Layout

```
AGENTS.md                   # instructions for agents consuming and contributing
CONSUMING.md                # how to pick products for a prototype (coverage table is generated)
brands.json                 # fictional brands, referenced by products
specifications.json         # shared values a shopper filters or compares
units.json                  # how products are sold: can, bag, piece, area…
categories.json             # category tree
products/*.json             # one file per published product (source of truth)
images/<id>/*.webp         # what a prototype loads: white, #f5f5f5 and styled photos
                            # (the *-white.png sources live in mocked-product-catalog-sources)
drafts/<id>.json            # products waiting for compliant photos
drafts/<id>.jpg             # their original reference photo
catalog.json                # generated: brands, specifications, categories, and published products
drafts.json                 # generated: the promotion queue
schema/product.schema.json  # JSON schema for products/*.json
scripts/validate.mjs        # metadata + image checks for products and drafts (pixels: changed PNGs only)
scripts/backgrounds.mjs     # paints the #f5f5f5 twin of a white photo
scripts/webp.mjs            # writes the white and gray WebPs of every changed source PNG
scripts/sources.mjs         # finds the sources repo (sibling folder or CATALOG_SOURCES)
scripts/changed-images.mjs  # which source PNGs changed, or all of them
scripts/build.mjs           # builds catalog.json, drafts.json and the coverage table
scripts/compat.mjs          # says whether a change is a major, minor or patch release
scripts/test-loader.mjs     # tests for loader.js
scripts/warm-cdn.mjs        # waits until jsDelivr serves every file of a new release
scripts/release.mjs         # npm run release: checks, versions, publishes, warms the CDN
loader.js                   # what a prototype imports: pins a release, filters, applies overrides
.github/workflows/          # validate on every PR, release on every merge (inactive until Actions is enabled)
```

Prototypes load the WebP. Validation and `npm run webp` read the PNG from the sources repo when it is present.

## Maintaining

### Releasing

Prototypes only see a change once it is released. After merging, from an up-to-date `main`:

```sh
npm run release -- --dry-run   # shows the version it would publish and why
npm run release
```

`release` refuses to run on a dirty tree or a stale `main`, runs `npm run check` and the compatibility check, picks the version (major when something was removed or a merged title has `!`, minor for additions and deprecations, patch otherwise), creates the GitHub release with notes, waits until jsDelivr serves every file of it (up to 10 minutes on a new release), and moves the `@MAJOR` range to it. It needs `gh` signed in with push rights. When nothing prototypes load has changed since the last release, it does nothing.

`.github/workflows/release.yml` runs the same script on every merge to `main`. It starts working as soon as GitHub Actions is enabled for the repo, and then nobody needs to run `release` by hand.

### Clone size

The PNG sources used to live here, and the history still holds them (about 1.5 GB of git objects), so history was left intact: the `@1` and `@1.x.y` tags prototypes load from jsDelivr stay valid. Clone with `git clone --filter=blob:none` and you get the current files (WebPs and JSON) in about 250 MB. New PNGs go to the sources repo, never here; `.gitignore` blocks `images/**/*.png`.
