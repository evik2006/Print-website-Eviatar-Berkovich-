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
   sips -Z 160 -s format jpeg -s formatOptions 80 "$f" --out "e/$f"   # thumbnail in the order emails
   ```
2. Add it to `PRINTS` in `prints.js` with `slug` (the page address), `title`, and `alt` (a one-sentence Hebrew description of the photo, used for screen readers and Google). `slot` is the wall position; to hang two prints one above the other, give both the same `slot` and add `tier: 'up'` / `tier: 'bottom'`.

Prices are in `SIZES` in `prints.js`. Contact details and the site address are in `SHOP`.

## Orders and payment

There is no payment on the site. "שליחת ההזמנה" sends the order to `api/order.js` (a Vercel function), which checks it, prices it again from `prints.js`, and sends two emails through [Resend](https://resend.com) from `orders@prints.eviatarberkovich.com`:

- to the shop (`SHOP.contactEmail`): the order and the customer's details; "reply" goes to the customer;
- to the customer: the order summary and when they'll be contacted to arrange payment (by the end of the next business day: Sunday to Thursday, and Friday until 13:00; orders from Friday 13:00 to Saturday are handled from Sunday); "reply" goes to the shop.

The Resend key is the `RESEND_API_KEY` environment variable in Vercel (Settings → Environment Variables). The sending domain is prints.eviatarberkovich.com (verified in Resend); its records (DKIM `resend._domainkey.prints`, SPF and bounces on `send.prints`, DMARC `_dmarc.prints`) are in Vercel's DNS for eviatarberkovich.com.

Spam protection: a hidden form field, a minimum time on the form, a same-site check, at most 5 orders per visitor per 15 minutes, and server-side checks of every field.

To try orders locally without sending email: `ORDER_DRY_RUN=1 node serve.mjs dist` (after `node build.mjs`); the emails it would send are at `/api/_sent`.

## Files

- `index.html` – markup and dialogs (product, cart, checkout, info); the template for every page
- `content.js` – copy shared by the page and the build (bio, shipping and returns, contact, search titles, descriptions, structured data)
- `main.js` – three.js corridor, camera, product panel, cart, checkout
- `prints.js` – catalogue, pricing and shop details
- `terms.html`, `accessibility.html`, `404.html` – terms (including cancellations and privacy), accessibility statement, not-found page
- `api/order.js`, `api/_order.js` – receiving an order and sending its emails (checks, business days, email text)
- `build.mjs`, `vercel.json` – the build and hosting settings
- `fonts/` – FbHatzofe (Hebrew), Bootzy (English titles), Trattatello (the wall title in the 3D scene). The site uses `Trattatello-title.woff2`: `Trattatello.ttf` with only the letters of "Eviatar Berkovich PRINTS" kept (77 KB instead of 932 KB, drawn identically). If the wall title's text changes, remake it from the full font with the new letters.
