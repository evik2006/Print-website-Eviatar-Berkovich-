// Page copy that has to be in the HTML itself (for search engines and screen readers), shared by
// the browser (main.js fills it in when running unbuilt) and build.mjs (writes it into each page).
import { SHOP, PRINTS, SIZES, FINISHES, BIO, priceOf, describe, EDITION_TEXT } from './prints.js';

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const printUrl = (p) => `/${p.slug}`;

// About: bio paragraphs, optional CV and links.
export function bioHTML() {
  return `
  ${BIO.paragraphs.map((t) => `<p>${t}</p>`).join('')}
  ${BIO.cv.map((sec) => `
    <h3>${sec.heading}</h3>
    <dl class="cv">${sec.rows.map(([year, text]) => `<dt>${year}</dt><dd>${text}</dd>`).join('')}</dl>`).join('')}
  ${BIO.links.length ? `<p class="info-links">${BIO.links.map((l) => `<a href="${l.href}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</p>` : ''}`;
}

// One link per print: the keyboard / screen-reader way through the 3D exhibition, and the links
// search engines follow to each print's own page.
export function walkHTML() {
  return PRINTS.map((p, i) => `<li><a href="${printUrl(p)}" data-i="${i}">צפייה בהדפס <span lang="en">${esc(p.title)}</span></a></li>`).join('');
}

// Frames, shipping, cancellations and returns: in the product panel, the about drawer and the cart.
export const PRINTING = `
    <details>
      <summary>על ההדפסה</summary>
      <p>כל היצירות מודפסות על נייר פיין ארט 320 גרם כבד ואיכותי. נייר ארכיוני שעמיד לאורך שנים ומעניק לפרינט עומק צבעים ופרטים יוצאי דופן.</p>
    </details>`;
export const SECTIONS = `
      <details>
        <summary>על המסגרות</summary>
        <p>מסגרת עץ דקה וקלאסית, מצוידת בזכוכית המסננת 70% מקרני ה-UV ומפחיתה השתקפויות לשמירת הצבע והבהירות לאורך זמן.</p>
      </details>
      <details>
        <summary>משלוח</summary>
        <p>משלוח חינם עד הבית, עד 30 ימי עסקים - נמסר ישירות על ידי היוצר.</p>
      </details>
      <details>
        <summary>ביטולים והחזרות</summary>
        <p>כל הדפס מיוצר במיוחד לפי הזמנה. ניתן לבטל הזמנה עד תחילת ההדפסה, בניכוי דמי ביטול של 5% או 100 ₪ (הנמוך מביניהם). לאחר תחילת ההדפסה אין אפשרות להחזרה או להחלפה. הדפס שהגיע פגום או ניזוק במשלוח יוחלף ללא עלות. <a href="/terms#cancellation">לפרטים המלאים בתקנון</a></p>
      </details>`;

// Legal pages, linked from the about drawer and the cart.
export const LEGAL_LINKS = `
    <p class="drawer__terms">
      <a href="/terms">תקנון האתר</a>
      <a href="/terms#cancellation">ביטולים והחזרות</a>
      <a href="/terms#privacy">מדיניות פרטיות</a>
      <a href="/accessibility">הצהרת נגישות</a>
    </p>`;

export function contactHTML() {
  return `
    <details>
      <summary>יצירת קשר</summary>
      <p class="contact-lines">${SHOP.contactName}<br><a href="mailto:${SHOP.contactEmail}" lang="en">${SHOP.contactEmail}</a><br><a href="tel:${SHOP.contactPhone}">${SHOP.contactPhone}</a></p>
    </details>`;
}

export const infoMoreHTML = () => PRINTING + SECTIONS + contactHTML() + LEGAL_LINKS;
export const cartMoreHTML = () => PRINTING + SECTIONS +
  `<p class="drawer__contact" lang="en"><a href="mailto:${SHOP.contactEmail}">${SHOP.contactEmail}</a></p>` + LEGAL_LINKS;

/* ---------- Search: titles, descriptions, structured data ---------- */

const prices = SIZES.flatMap((s) => FINISHES.map((f) => priceOf(s.id, f.id)));
export const PRICE_MIN = Math.min(...prices);
export const PRICE_MAX = Math.max(...prices);
const sizesText = SIZES.map((s) => s.label.replace(/[⁦⁩]/g, '')).join(' ו־');

export const HOME_META = {
  title: 'הדפסי צילום במהדורה מוגבלת | אביתר ברקוביץ',
  description: `תערוכה וירטואלית וחנות של הדפסי צילום פיין ארט מאת אביתר ברקוביץ, שצולמו בפילם. כל צילום ב${EDITION_TEXT}, בגדלים ${sizesText}, עם או בלי מסגרת. משלוח חינם.`,
};

export function printMeta(p) {
  return {
    title: `${p.title} | הדפס צילום במהדורה מוגבלת | אביתר ברקוביץ`,
    description: `${describe(p)} הדפס צילום פיין ארט מאת אביתר ברקוביץ, ב${EDITION_TEXT}, ${sizesText}, החל מ־₪${PRICE_MIN.toLocaleString('en-US')}. משלוח חינם.`,
  };
}

// schema.org Product, one offer per size and finish.
export function productJSONLD(p) {
  const url = SHOP.siteUrl + printUrl(p);
  const shipping = {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: 0, currency: SHOP.currency },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IL' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 25, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 5, unitCode: 'DAY' },
    },
  };
  const returns = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'IL',
    returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
  };
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.title,
    description: `${describe(p)} הדפס צילום פיין ארט על נייר ארכיוני 320 גרם, ב${EDITION_TEXT}.`,
    additionalProperty: [{ '@type': 'PropertyValue', name: 'מהדורה', value: EDITION_TEXT }],
    image: [SHOP.siteUrl + '/' + p.src],
    sku: `EB-${p.id}`,
    brand: { '@type': 'Brand', name: SHOP.contactName },
    offers: SIZES.flatMap((s) => FINISHES.map((f) => ({
      '@type': 'Offer',
      name: `${s.label.replace(/[⁦⁩]/g, '')}, ${f.label}`,
      sku: `EB-${p.id}-${s.id}-${f.id}`,
      price: priceOf(s.id, f.id),
      priceCurrency: SHOP.currency,
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      url,
      shippingDetails: shipping,
      hasMerchantReturnPolicy: returns,
    }))),
  };
}

export function siteJSONLD() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name: 'Eviatar Berkovich Prints', inLanguage: 'he', url: SHOP.siteUrl + '/' },
      {
        '@type': 'OnlineStore', name: 'Eviatar Berkovich Prints', url: SHOP.siteUrl + '/',
        logo: SHOP.siteUrl + '/assets/logo-mark.png', email: SHOP.contactEmail, telephone: SHOP.contactPhone,
        sameAs: [SHOP.portfolioUrl],
      },
    ],
  };
}
