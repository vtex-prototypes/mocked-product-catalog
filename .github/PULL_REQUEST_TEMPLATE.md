## Type

<!-- Pick one. Content and framework changes go in separate PRs. -->

- [ ] Content: products, variants, photos, drafts, categories, brands, specifications
- [ ] Framework: schema, validator, scripts, build, CI, image spec, docs

## What this adds

<!-- e.g. "Promotes 6 drafts in Esportes > Casacos" or "second image for pillow" -->

## If this promotes a draft

- [ ] The product keeps the draft's `id` and `categoryId`
- [ ] Images were regenerated from the draft photo (not edited from it) and the product is still recognizably the same
- [ ] `drafts/<id>.json` and `drafts/<id>.jpg` were deleted

## Checklist

The validator (`npm run check`, with the sources repo next to this one) covers metadata, file layout, 1024×1024 PNG and a true-white background. These three can only be checked by eye, so please confirm them:

- [ ] No shadows under or around the product (no soft gray on the background)
- [ ] No text, logos, brand tags or labels anywhere in a clean image. A styled image (brand products only) shows at most the fictional brand's name from `brands.json`, with no real brand anywhere
- [ ] The product is fictional or generic. No trademarks, no real brand names, no real product photos
- [ ] No design a shopper would tie to a brand or model (an iPhone-shaped phone, a Ferrari-shaped car). A color alone is fine
- [ ] No two products share a photo. Sizes, gauges, ratings, models, packs and intended uses are variants of one product, or nothing, never separate products
- [ ] Option names say the dimension (Rating, Gauge) and values only the answer (20 A): no repeated option name, no placeholders like Original or Alternate, real sizes
- [ ] Every new product has a photo distinguishable at a glance; lookalike photos were explicitly approved
- [ ] Products whose use affects the decision include an application photo; every paint shows a matching painted surface

And:

- [ ] No `.png` in this PR. New or changed `*-white.png` are pushed to `vtex-prototypes/mocked-product-catalog-sources` (link its PR or commit here), and the WebPs are committed here
- [ ] `npm run check` passes locally
- [ ] Nothing a prototype can reference was removed or renamed. If something had to go, it was deprecated in an earlier release and the title starts with `content!:` or `framework!:`
- [ ] `en` and `pt-BR` copy both read naturally (not a literal translation of each other)
- [ ] Name is a long, marketplace-style listing (product, size, material, color, key features; a brand only when the product has one)
- [ ] `BRL` and `USD` prices are what a store in each market would actually charge
- [ ] If the product is on sale, `listPrice` is set in both currencies and is higher than `price`
