# Prints — Eviatar Berkovich

A walk-through 3D exhibition shop at https://prints.eviatarberkovich.com. Scrolling moves you along a curved gallery corridor. Clicking a print opens it with size and frame options.

## Run locally

```
node serve.mjs            # the working files, http://localhost:3000
npm run preview           # the built site (what goes live), http://localhost:3000
PORT=4173 node serve.mjs  # if 3000 is taken
```

## Publishing

Pushing to the GitHub repository's main branch deploys to Vercel. Vercel runs `node build.mjs` (see `vercel.json`), which writes `dist/`:

- `index.html`, plus one page per print at `/<slug>` (for example `/stages-of-sleep`). Each page has its own title, description, link preview and schema.org Product data, and its text is in the HTML itself. It is the same gallery, opened on that print.
- `sitemap.xml` and `robots.txt`.
- Only the files the site uses. Reference images and sources in this folder are not uploaded (see `.gitignore`).

## Add or change prints

1. Put the image in `photos/`, named `<slug>-eviatar-berkovich.jpg` (JPG, about 2000px on the long edge), and make its phone and preview versions (macOS):
   ```
   cd photos && f=<slug>-eviatar-berkovich.jpg
   sips -Z 1600 -s format jpeg -s formatOptions 85 "$f" --out "m/$f"
   sips -Z 64 -s format jpeg -s formatOptions 70 "$f" --out "t/$f"
   ```
2. Add it to `PRINTS` in `prints.js` with `slug` (the page address), `title`, and `alt` (a one-sentence Hebrew description of the photo, used for screen readers and Google). `slot` is the wall position; to hang two prints one above the other, give both the same `slot` and add `tier: 'up'` / `tier: 'bottom'`.

Prices are in `SIZES` in `prints.js`. The edition size, contact details and site address are in `SHOP`.

## Orders and payment

`SHOP.checkoutUrl` in `prints.js` is empty, so orders go by email: after the contact form, the customer's mail app opens with the order addressed to `SHOP.contactEmail`. When the payment provider is connected, set `SHOP.checkoutUrl`. The buttons then read "לתשלום", and the form saves the order to `sessionStorage` (`order`), fires a `checkout:pay` event and goes to the payment page.

## Files

- `index.html` – markup and dialogs (product, cart, checkout, info); the template for every page
- `content.js` – copy shared by the page and the build (bio, shipping and returns, contact, search titles, descriptions, structured data)
- `main.js` – three.js corridor, camera, product panel, cart, checkout
- `prints.js` – catalogue, pricing and shop details
- `terms.html`, `accessibility.html`, `404.html` – terms (including cancellations and privacy), accessibility statement, not-found page
- `build.mjs`, `vercel.json` – the build and hosting settings
- `fonts/` – FbHatzofe (Hebrew), Bootzy (English titles), Trattatello (the wall title in the 3D scene). The site uses `Trattatello-title.woff2`: `Trattatello.ttf` with only the letters of "Eviatar Berkovich PRINTS" kept (77 KB instead of 932 KB, drawn identically). If the wall title's text changes, remake it from the full font with the new letters.
