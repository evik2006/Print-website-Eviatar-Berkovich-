// Catalogue + pricing. Edit this file to add your own photographs.
//
// For each print, put the image in ./photos/ and set `src: 'photos/your-file.jpg'`.
// Orientation (portrait / landscape) is detected from the image automatically.

export const SHOP = {
  name: 'Eviatar Berkovich',
  // Contact details: "יצירת קשר" in the about drawer; the email also sits at the foot of the cart.
  // Orders are emailed to contactEmail (api/order.js), and customers' replies go there too.
  contactName: 'אביתר ברקוביץ',
  contactEmail: 'dodly1111@gmail.com',
  contactPhone: '0533401482',
  currency: 'ILS',
  // The site's public address (no trailing slash), for search engines and link previews.
  siteUrl: 'https://prints.eviatarberkovich.com',
  portfolioUrl: 'https://eviatarberkovich.com',
};

// No shipping: every order is picked up in person, by appointment arranged after the order. The
// customer picks one of these places on the order form; the exact address is given when arranging.
export const PICKUP = [
  { id: 'tel-aviv', label: 'תל אביב' },
  { id: 'rehovot', label: 'רחובות' },
];
export const pickupOf = (id) => PICKUP.find((p) => p.id === id);
export const PICKUP_NOTE = 'איסוף עצמי מתל אביב או מרחובות, בתיאום מראש לאחר ההזמנה. ההדפס מוכן לאיסוף בתוך עד 30 ימי עסקים.';

// Gift vouchers and discount codes, entered on the checkout page (case doesn't matter).
// { type: 'percent', value: 10 } takes 10% off; { type: 'amount', value: 200 } takes ₪200 off.
export const DISCOUNTS = {
  // WELCOME10: { type: 'percent', value: 10 },
};

// Display order = wall position (`slot`, 0-based). Two positions hold a stacked pair: `tier: 'up'`
// hangs above `tier: 'bottom'` in the same column. Titles are the source filenames.
// Places and years are empty until the real ones are added; empty ones are simply not shown.
export const PRINTS = [
  { id: '01', shotIn: 'בברלין', shotYear: 2024,        slot: 0,  title: 'Abbey',             place: '', year: '', src: 'photos/abbey-eviatar-berkovich.jpg',
    slug: 'abbey',
    alt: 'צללית של אדם הולך בשביל בין קירות בטון גבוהים, עטוף ערפל מים שמואר באור שמש נגדי.' },
  { id: '02', shotIn: 'ביפן', shotYear: 2026,        slot: 1,  title: 'The Tree Of Life',  place: '', year: '', src: 'photos/the-tree-of-life-eviatar-berkovich.jpg',
    slug: 'the-tree-of-life',
    alt: 'מזרקה ספירלית מבטון שממנה מתפתל ערוץ מים צר על פני מדשאה ירוקה, אל עבר עץ בודד ועגול על רקע יער.' },
  { id: '03', shotIn: 'ביפן', shotYear: 2026,        slot: 2,  title: 'Stages Of Sleep',   place: '', year: '', src: 'photos/stages-of-sleep-eviatar-berkovich.jpg',
    slug: 'stages-of-sleep',
    alt: 'אב מחבק מאחור ילדה ישנה בתוך מעילו, כשהם יושבים על מיטת שדה בדשא של פסטיבל, ואוהלים לבנים ברקע.' },
  { id: '04', shotIn: 'בתאילנד', shotYear: 2026,        slot: 3,  title: 'The Wall',          place: '', year: '', src: 'photos/the-wall-eviatar-berkovich.jpg',
    slug: 'the-wall',
    alt: 'ילד במדי בית ספר עומד על שרפרף פלסטיק ירוק מול חומת לבנים עתיקה, ושרפרף ורוד מרחף לצדו באוויר.' },
  { id: '05-up', shotIn: 'בתל אביב', shotYear: 2026,     slot: 4,  tier: 'up',     title: 'Gate5',       place: '', year: '', src: 'photos/gate5-eviatar-berkovich.jpg',
    slug: 'gate5',
    alt: 'יציע אוהדים צפוף בחולצות אדומות ולבנות, מניפים דגלים ופיסות נייר במשחק כדורגל.' },
  { id: '05-bottom', shotIn: 'בתל אביב', shotYear: 2026, slot: 4,  tier: 'bottom', title: 'Red Or Dead', place: '', year: '', src: 'photos/red-or-dead-eviatar-berkovich.jpg',
    slug: 'red-or-dead',
    alt: 'אוהדים בחולצות אדומות עומדים ביציע אצטדיון באור שמש של אחר הצהריים, חלקם צועקים ומריעים.' },
  { id: '06-up', shotIn: 'ביפן', shotYear: 2026,     slot: 5,  tier: 'up',     title: 'Youth',       place: '', year: '', src: 'photos/youth-eviatar-berkovich.jpg',
    slug: 'youth',
    alt: 'מבט מלמעלה על צעירים חשופי חזה המטפסים על סלע מכוסה צמחייה מעל נהר בצבע טורקיז.' },
  { id: '06-bottom', shotIn: 'ביפן', shotYear: 2026, slot: 5,  tier: 'bottom', title: 'Hypnic Jerk', place: '', year: '', src: 'photos/hypnic-jerk-eviatar-berkovich.jpg',
    slug: 'hypnic-jerk',
    alt: 'נער קופץ מסלע גבוה אל בריכה טורקיזית בלב יער, וחבריו צופים בו מהמים ומראש הסלע.' },
  { id: '07', shotIn: 'ביפן', shotYear: 2026,        slot: 6,  title: 'Ishizuchi',         place: '', year: '', src: 'photos/ishizuchi-eviatar-berkovich.jpg',
    slug: 'ishizuchi',
    alt: 'יער עצי מחט גבוהים עטוף ערפל, ואור רך מסתנן בין הענפים.' },
  { id: '08', shotIn: 'ביפן', shotYear: 2026,        slot: 7,  title: 'Bental',            place: '', year: '', src: 'photos/bental-eviatar-berkovich.jpg',
    slug: 'bental',
    alt: 'פרה חומה שותה ממים מהבילים, ומאחוריה אנשים טובלים במעיין חם תחת שמיים מעוננים.' },
  { id: '09', shotIn: 'ביפן', shotYear: 2026,        slot: 8,  title: 'Fart',              place: '', year: '', src: 'photos/fart-eviatar-berkovich.jpg',
    slug: 'fart',
    alt: 'חקלאי בכובע מצחייה ובמגפיים מתכופף בשדה אורז קצור, לצד ערימת קש שמעלה עשן.' },
  { id: '10', shotIn: 'ביפן', shotYear: 2026,        slot: 9,  title: 'No Cap',            place: '', year: '', src: 'photos/no-cap-eviatar-berkovich.jpg',
    slug: 'no-cap',
    alt: 'נגר בכובע קש כורע על קורת עץ ועובד על גג של בית יפני מסורתי, בין גגות רעפים.' },
  { id: '11', shotIn: 'ביפן', shotYear: 2026,        slot: 10, title: 'The Sea Between Us', place: '', year: '', src: 'photos/the-sea-between-us-eviatar-berkovich.jpg',
    slug: 'the-sea-between-us',
    alt: 'שתי נשים צעירות צמודות מצח אל מצח ומחייכות, ושערן מתבדר ברוח באור רך.' },
  { id: '12', shotIn: 'ביפן', shotYear: 2026,        slot: 11, title: 'Blonde',            place: '', year: '', src: 'photos/blonde-eviatar-berkovich.jpg',
    slug: 'blonde',
    alt: 'צעירה בשיער בלונדיני ובכומתה כחולה מביטה לאחור אל המצלמה, כשהיא יושבת לצד צעיר על רציף מול המים.' },
  { id: '13', shotIn: 'ביפן', shotYear: 2026,        slot: 12, title: 'Unknown is coming',  place: '', year: '', src: 'photos/unknown-is-coming-eviatar-berkovich.jpg',
    slug: 'unknown-is-coming',
    alt: 'ריבוע אחרון של אורז זהוב שטרם נקצר באמצע שדה קצור, מול בתים כפריים, הרים ושמיים מעוננים.' },
];

// Wall positions in order, each with the prints hung there (top first).
export const SLOTS = [...new Set(PRINTS.map((p) => p.slot))].sort((a, b) => a - b)
  .map((slot) => PRINTS.map((p, i) => ({ p, i })).filter(({ p }) => p.slot === slot)
    .sort((a, b) => (a.p.tier === 'bottom') - (b.p.tier === 'bottom')).map(({ i }) => i));

// "Place, year", skipping whichever is missing.
// Description for screen readers and search engines only (image alt text, page description,
// product data), never shown on screen: what the photo shows, then where and when it was taken.
// `shotIn` / `shotYear` are used only here; `place` / `year` are the ones shown in the panel.
export const describe = (p) => `${p.alt} צולם ${p.shotIn}, ${p.shotYear}.`;

export const placeYear = (p) => [p.place, p.year].filter(Boolean).join(', ');

// Finishes are mutually exclusive: a print is either paper only, or framed in one of three
// thin classic wooden frames. Each frame's label is its reference image's filename.
// Every frame is offered for every print and every size. Order: white, black, brown (oak).
export const FINISHES = [
  { id: 'paper', label: 'הדפס בלבד',       note: 'הדפס על נייר פיין ארט, ללא מסגרת' },
  { id: 'white', label: 'מסגרת לבנה',      note: 'מסגרת עץ קלאסית ודקה צבועה לבן, ההדפס מאחורי זכוכית', image: 'מסגרת לבנה.png' },
  { id: 'black', label: 'מסגרת שחורה',     note: 'מסגרת עץ קלאסית ודקה צבועה שחור, ההדפס מאחורי זכוכית', image: 'מסגרת שחורה.png' },
  { id: 'oak',   label: 'מסגרת אלון כהה',  note: 'מסגרת עץ קלאסית ודקה בגוון אלון כהה, ההדפס מאחורי זכוכית', image: 'מסגרת אלון כהה.png' },
];
export const FRAME_IDS = FINISHES.filter((f) => f.id !== 'paper').map((f) => f.id);

// Prices in ILS. The frame price depends only on the size, never on the frame colour:
//   30 × 45: print 400 + frame 520   =   920 framed
//   60 × 90: print 650 + frame 1,500 = 2,150 framed
export const SIZES = [
  { id: '30x45', label: '⁦30 × 45⁩ ס״מ', long: 45, base: 400, frame: 520 },
  { id: '60x90', label: '⁦60 × 90⁩ ס״מ', long: 90, base: 650, frame: 1500 },
];

export const sizeOf = (sizeId) => SIZES.find((s) => s.id === sizeId);
export const finishOf = (finishId) => FINISHES.find((f) => f.id === finishId);
export const isFramed = (finishId) => FRAME_IDS.includes(finishId);

// True for any size/finish pair this shop sells (used to drop stale saved carts).
export function isValidChoice(sizeId, finishId) {
  return Boolean(sizeOf(sizeId) && finishOf(finishId));
}

export function framePrice(sizeId, finishId) {
  return isFramed(finishId) ? sizeOf(sizeId).frame : 0;
}

export function priceOf(sizeId, finishId) {
  return sizeOf(sizeId).base + framePrice(sizeId, finishId);
}

export const formatILS = (n) => '₪' + n.toLocaleString('en-US');
// A price or other Latin/number run kept in its own direction inside Hebrew text.
export const ltr = (t) => `\u2066${t}\u2069`;

// Info panel (אודות): one paragraph per entry. `cv` sections (heading + [year, text] rows) are optional.
export const BIO = {
  name: 'Eviatar Berkovich',
  paragraphs: [
    'בנימה אישית, אני אביתר ברקוביץ׳, בן 21 - צלם, במאי ועורך, בוגר מגמת הקולנוע בתיכון לאמנויות תלמה ילין.',
    'באתר אני מציע למכירה עבודות נבחרות מ2024-2027, שכולן צולמו בפילם 35 מ״מ או 120 מ״מ.',
    'אני חווה את מלאכת הצילום האנלוגי כעבודה פנימית שעוזרת למקד את נקודת המבט שלי כאדם. הניסיון ״לתפוס את הרגע הנכון״ כצלם הוא גם ניסיון להיות נוכח, ולהביע עניין וחמלה כלפי הסביבה שלי. אני שואב נחמה והודיה מרגעי האור שמוצאים בי מבט עדין ואוהב כלפי מה שקיים, ומקווה שהצילומים ימצאו בכם את אותו המבט.',
  ],
  cv: [],
  links: [
    // { label: 'Instagram', href: 'https://instagram.com/…' },
  ],
};
