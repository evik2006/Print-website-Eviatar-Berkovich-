// Build: `node build.mjs` writes the public site to ./dist (Vercel runs this on every deploy).
//
// - dist/index.html: the gallery, with its copy (bio, print links, pickup, returns…) already in
//   the HTML rather than only added by JavaScript.
// - dist/<slug>.html: one page per print (/stages-of-sleep), with its own title, description,
//   image, link preview and schema.org Product data. It is the same gallery, opened on that print.
// - dist/sitemap.xml, dist/robots.txt
// - only the files the site uses are copied (no reference images, videos or sources).
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { SHOP, PRINTS, SIZES, FINISHES, priceOf, describe } from './prints.js';
import {
  bioHTML, walkHTML, SECTIONS, infoMoreHTML, cartMoreHTML, printUrl, printMeta, HOME_META,
  productJSONLD, siteJSONLD, printSummaryHTML, INSTAGRAM,
} from './content.js';

const OUT = 'dist';
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

// Replace exactly one occurrence, or stop the build (so a changed template is noticed).
function fill(html, find, replace) {
  const n = html.split(find).length - 1;
  if (n !== 1) throw new Error(`build: expected one "${find}" in index.html, found ${n}`);
  return html.replace(find, () => replace);
}

const template = await readFile('index.html', 'utf8');

function page({ path, title, description, image, imageAlt, jsonld, print }) {
  const url = SHOP.siteUrl + path;
  let html = template;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(description)}">`);
  // Start the nearest photos downloading at once, in parallel with the 3D set-up: the phone-size
  // versions on touch screens, full size elsewhere (the same files the gallery then asks for).
  const near = print ? [print] : PRINTS.filter((p) => p.slot <= 1);
  const preload = near.map((p) => `  <link rel="preload" as="image" href="/${p.src.replace('photos/', 'photos/m/')}?v=2" media="(pointer: coarse), (max-width: 720px)">
  <link rel="preload" as="image" href="/${p.src}" media="(pointer: fine) and (min-width: 721px)">`).join('\n');
  html = fill(html, '</head>', `${preload}
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="${print ? 'product' : 'website'}">
  <meta property="og:site_name" content="Eviatar Berkovich Prints">
  <meta property="og:locale" content="he_IL">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${image}">
  <meta property="og:image:alt" content="${esc(imageAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${json(jsonld)}</script>
</head>`);
  html = fill(html, '<ol class="sr-walk" id="walk" tabindex="-1" aria-label="ההדפסים בתערוכה"></ol>',
    `<ol class="sr-walk" id="walk" tabindex="-1" aria-label="ההדפסים בתערוכה">${walkHTML()}</ol>`);
  html = fill(html, '<div class="info-body"></div>', `<div class="info-body">${bioHTML()}</div>`);
  html = fill(html, '<div class="about-sections"></div>', `<div class="about-sections">${SECTIONS}</div>`);
  // Two drawers have a "more" block: the cart's comes first in the page, then the about drawer's.
  html = html.replace('<div class="drawer__more"></div>', () => `<div class="drawer__more">${cartMoreHTML()}</div>`);
  html = html.replace('<div class="drawer__more"></div>', () => `<div class="drawer__more">${infoMoreHTML()}</div>`);
  if (print) {
    html = fill(html, '<h1 class="visually-hidden">הדפסים מאת אביתר ברקוביץ׳</h1>',
      `<h1 class="visually-hidden"><span lang="en">${esc(print.title)}</span> — הדפס צילום מאת אביתר ברקוביץ׳</h1>
    ${printSummaryHTML(print)}`);
    html = fill(html, '<h2 class="panel__title" id="p-title" lang="en"></h2>',
      `<h2 class="panel__title" id="p-title" lang="en">${esc(print.title)}</h2>`);
    html = fill(html, '<img class="panel__img visually-hidden" alt="">',
      `<img class="panel__img visually-hidden" src="/${print.src}" alt="${esc(describe(print))}">`);
  }
  return html;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

// Pages
await writeFile(`${OUT}/index.html`, page({
  path: '/', ...HOME_META,
  image: `${SHOP.siteUrl}/assets/og.jpg`, imageAlt: 'התערוכה הווירטואלית של אביתר ברקוביץ: מסדרון גלריה מעוגל עם הדפסי צילום על הקיר',
  jsonld: siteJSONLD(),
}));
for (const p of PRINTS) {
  await writeFile(`${OUT}${printUrl(p)}.html`, page({
    path: printUrl(p), ...printMeta(p),
    image: `${SHOP.siteUrl}/${p.src}`, imageAlt: describe(p),
    jsonld: productJSONLD(p), print: p,
  }));
}

// Files the site uses
const files = [
  'main.js', 'prints.js', 'content.js', 'styles.css', 'terms.html', 'accessibility.html', '404.html',
  'assets/logo-mark.png', 'assets/loupe.svg', 'assets/loupe-out.svg', 'assets/og.jpg',
  'fonts/FbHatzofe-Regular.otf', 'fonts/FbHatzofe-Bold.otf', 'fonts/Bootzy TM Regular.otf', 'fonts/Trattatello-title.woff2',
  ...PRINTS.map((p) => p.src),
  // Phone-size (1600 px) and tiny preview (64 px) versions, made from the full photo with
  // `sips -Z 1600 -s formatOptions 85` and `sips -Z 64 -s formatOptions 70` (see README).
  ...PRINTS.map((p) => p.src.replace('photos/', 'photos/m/')),
  ...PRINTS.map((p) => p.src.replace('photos/', 'photos/t/')),
  // Order-email thumbnails (160 px, `sips -Z 160 -s formatOptions 80`), linked from the emails.
  ...PRINTS.map((p) => p.src.replace('photos/', 'photos/e/')),
];
for (const f of files) {
  if (!existsSync(f)) throw new Error(`build: missing ${f}`);
  await cp(f, `${OUT}/${f}`, { recursive: true });
}

// Search engines
const today = new Date().toISOString().slice(0, 10);
const urls = ['/', ...PRINTS.map(printUrl), '/terms', '/accessibility'];
await writeFile(`${OUT}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => {
    const p = PRINTS.find((x) => printUrl(x) === u);
    return `  <url>
    <loc>${SHOP.siteUrl}${u === '/' ? '/' : u}</loc>
    <lastmod>${today}</lastmod>${p ? `
    <image:image><image:loc>${SHOP.siteUrl}/${encodeURI(p.src)}</image:loc></image:image>` : ''}
  </url>`;
  }).join('\n')}
</urlset>
`);
// Every crawler is welcome, including the ones AI tools search and answer with (named so it's
// explicit: a group of its own replaces the * group for that crawler).
const bots = ['Googlebot', 'Google-Extended', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Applebot', 'Applebot-Extended'];
await writeFile(`${OUT}/robots.txt`, `${bots.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')}
User-agent: *
Allow: /

Sitemap: ${SHOP.siteUrl}/sitemap.xml
`);

// llms.txt: a plain summary of who is behind the shop and what it sells, for AI tools (a proposed
// convention, not a standard: harmless for everything else).
const plain = (t) => t.replace(/[\u2066-\u2069]/g, '');
await writeFile(`${OUT}/llms.txt`, `# Eviatar Berkovich Prints (הדפסי צילום | אביתר ברקוביץ)

> Online shop of fine art photography prints by Eviatar Berkovich (אביתר ברקוביץ), an Israeli photographer, director and cinematographer based in Tel Aviv. Every photograph was shot on 35 mm or 120 film and is printed to order on 320 g archival fine art paper, with or without a thin wooden frame. There is no shipping: orders are picked up in person in Tel Aviv or Rehovot, by appointment arranged after the order. The site is in Hebrew and shows the prints in a virtual 3D exhibition.

- Photographer: Eviatar Berkovich (אביתר ברקוביץ), portfolio: ${SHOP.portfolioUrl}, Instagram: ${INSTAGRAM}
- Shop: ${SHOP.siteUrl}/
- Contact: ${SHOP.contactEmail}, ${SHOP.contactPhone}
- How to order: choose a print, size and finish on the site and send the order; the photographer then contacts the buyer within one business day to arrange payment and the pickup. Each print is made to order and is ready for pickup within 30 business days.

## Sizes and prices (ILS)

${SIZES.map((s) => `- ${plain(s.label)}: ${FINISHES.map((f) => `${f.label} ₪${priceOf(s.id, f.id).toLocaleString('en-US')}`).join(', ')}`).join('\n')}

Finishes: ${FINISHES.map((f) => `${f.label} (${f.note})`).join('; ')}.

## Prints

${PRINTS.map((p) => `- [${p.title}](${SHOP.siteUrl}${printUrl(p)}): ${describe(p)}`).join('\n')}

## More

- [Terms, cancellations and privacy](${SHOP.siteUrl}/terms)
- [Accessibility statement](${SHOP.siteUrl}/accessibility)
`);

// IndexNow (Bing, Yandex and others): the key file proves the site may submit its own addresses.
const INDEXNOW_KEY = '002282ee27e40622959241175700cd27';
await writeFile(`${OUT}/${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);

console.log(`build: ${PRINTS.length + 1} pages and ${files.length} files in ./${OUT}`);
