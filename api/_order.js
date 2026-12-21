// Orders: checking an order, pricing it from the catalogue, business days, and the two emails.
// Used by api/order.js (the files in api/ whose names start with "_" are not web addresses).
import { SHOP, PRINTS, DISCOUNTS, sizeOf, finishOf, priceOf, formatILS } from '../prints.js';

/* ---------- Checking ---------- */

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max + 1) : '');
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const PHONE = /^\+?[0-9][0-9 \-]{7,19}$/;

// Returns { order } or { error, field }. Prices always come from the catalogue, never from the browser.
export function checkOrder(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid' };
  const c = body.customer || {};
  const fields = {
    firstName: [c.firstName, 60], lastName: [c.lastName, 60], email: [c.email, 254], phone: [c.phone, 20],
  };
  const customer = {};
  for (const [k, [v, max]] of Object.entries(fields)) {
    const t = clean(v, max);
    if (!t || t.length > max) return { error: 'invalid', field: k };
    customer[k] = t;
  }
  if (!EMAIL.test(customer.email)) return { error: 'invalid', field: 'email' };
  if (!PHONE.test(customer.phone)) return { error: 'invalid', field: 'phone' };

  const address = (a, prefix) => {
    a = a || {};
    const out = {};
    for (const [k, max, required] of [['city', 80, true], ['street', 80, true], ['house', 10, true], ['apartment', 10, false], ['zip', 10, true]]) {
      const t = clean(a[k], max);
      if ((required && !t) || t.length > max) return { error: 'invalid', field: prefix + k };
      out[k] = t;
    }
    return out;
  };
  const shipping = address(body.shipping, '');
  if (shipping.error) return shipping;
  const billingSame = body.billing == null;
  const billing = billingSame ? null : address(body.billing, 'billing_');
  if (billing?.error) return billing;

  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 20) return { error: 'invalid', field: 'items' };
  const items = [];
  for (const it of body.items) {
    const p = PRINTS.find((x) => x.id === it?.id);
    const qty = Number(it?.qty);
    if (!p || !sizeOf(it.size) || !finishOf(it.finish) || !Number.isInteger(qty) || qty < 1 || qty > 10) return { error: 'invalid', field: 'items' };
    items.push({ title: p.title, size: sizeOf(it.size).label, finish: finishOf(it.finish).label, qty, price: priceOf(it.size, it.finish) });
  }
  const subtotal = items.reduce((n, it) => n + it.price * it.qty, 0);
  let discount = null;
  const code = clean(body.discountCode, 40).toUpperCase();
  const found = code && Object.entries(DISCOUNTS).find(([k]) => k.toUpperCase() === code);
  if (found) {
    const d = found[1];
    const amount = Math.min(subtotal, d.type === 'percent' ? Math.round((subtotal * d.value) / 100) : d.value);
    discount = { code, amount };
  }
  const total = subtotal - (discount ? discount.amount : 0);
  return { order: { customer, shipping, billing, items, subtotal, discount, total } };
}

export function orderNumber(date, random) {
  const p = israelTime(date);
  return `EB-${String(p.year).slice(2)}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}-${String(random % 10000).padStart(4, '0')}`;
}

/* ---------- Business days (Israel): Sunday to Thursday, and Friday until 13:00 ---------- */

function israelTime(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { year: +parts.year, month: +parts.month, day: +parts.day, hour: +parts.hour, minute: +parts.minute, weekday };
}

// When the customer will hear back: by the end of the next business day. An order that comes in on
// Friday after 13:00 or on Saturday is handled from Sunday, so by the end of Sunday.
export function contactBy(date) {
  const t = israelTime(date);
  const inHours = t.weekday <= 4 || (t.weekday === 5 && t.hour < 13);
  // Calendar days in UTC (noon), so adding days never trips over clock changes.
  const day = new Date(Date.UTC(t.year, t.month - 1, t.day, 12));
  const add = (n) => day.setUTCDate(day.getUTCDate() + n);
  if (inHours) { add(1); while (day.getUTCDay() === 6) add(1); }  // the next business day (Friday -> Sunday)
  else while (day.getUTCDay() !== 0) add(1);                       // the coming Sunday
  const label = new Intl.DateTimeFormat('he-IL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(day);
  const friday = day.getUTCDay() === 5;
  return { weekend: !inHours, text: `עד ${label}${friday ? ' בשעה 13:00' : ''}` };
}

export function israelDateTime(date) {
  return new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'long', timeStyle: 'short' }).format(date);
}

/* ---------- Emails ---------- */

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (t) => String(t).replace(/[⁦-⁩]/g, '');
const money = (n) => formatILS(n);
const addr = (a) => `${a.street} ${a.house}${a.apartment ? `, דירה ${a.apartment}` : ''}, ${a.city}, ${a.zip}`;
const HOURS = 'ימי עסקים: ראשון עד חמישי, ושישי עד 13:00.';

function lines(o) {
  return o.items.map((it) => ({
    name: it.title, detail: `${plain(it.size)} · ${it.finish}${it.qty > 1 ? ` · ×${it.qty}` : ''}`, price: money(it.price * it.qty),
  }));
}

// One HTML layout for both emails: right to left, plain and readable in every mail app.
function html({ intro, o, number, when, contact, footer }) {
  const row = (a, b, strong) => `<tr><td style="padding:6px 0;${strong ? 'font-weight:bold;font-size:17px;' : ''}">${a}</td><td style="padding:6px 0;text-align:left;white-space:nowrap;${strong ? 'font-weight:bold;font-size:17px;' : ''}"><span dir="ltr">${b}</span></td></tr>`;
  const items = lines(o).map((l) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e4e2dd;"><div lang="en" style="font-size:16px;">${esc(l.name)}</div><div style="color:#5f5f5c;font-size:13px;">${esc(l.detail)}</div></td><td style="padding:10px 0;border-bottom:1px solid #e4e2dd;text-align:left;white-space:nowrap;vertical-align:top;"><span dir="ltr">${l.price}</span></td></tr>`).join('');
  const detail = (k, v) => `<tr><td style="padding:3px 0 3px 14px;color:#5f5f5c;white-space:nowrap;vertical-align:top;">${k}</td><td style="padding:3px 0;">${v}</td></tr>`;
  const c = o.customer;
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#f2f1ee;">
<div dir="rtl" style="max-width:560px;margin:0 auto;padding:28px 22px;font-family:Arial,'Arial Hebrew',sans-serif;font-size:15px;line-height:1.6;color:#141414;background:#fbfbf9;text-align:right;">
  <div lang="en" style="font-size:13px;letter-spacing:.12em;color:#5f5f5c;">EVIATAR BERKOVICH PRINTS</div>
  ${intro}
  <p style="margin:18px 0 4px;color:#5f5f5c;font-size:13px;">הזמנה <span dir="ltr">${esc(number)}</span> · ${esc(when)}</p>
  <table role="presentation" style="width:100%;border-collapse:collapse;border-top:1px solid #e4e2dd;">${items}</table>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:8px;">
    ${row('סכום ביניים', money(o.subtotal))}
    ${o.discount ? row(`הנחה (<span dir="ltr">${esc(o.discount.code)}</span>)`, `−${money(o.discount.amount)}`) : ''}
    ${row('משלוח', 'חינם')}
    ${row('סה״כ לתשלום', money(o.total), true)}
  </table>
  <h2 style="font-size:15px;margin:26px 0 6px;">פרטי ההזמנה</h2>
  <table role="presentation" style="border-collapse:collapse;font-size:14px;">
    ${detail('שם', esc(`${c.firstName} ${c.lastName}`))}
    ${detail('טלפון', `<a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}" dir="ltr" style="color:#141414;">${esc(c.phone)}</a>`)}
    ${detail('אימייל', `<a href="mailto:${esc(c.email)}" dir="ltr" style="color:#141414;">${esc(c.email)}</a>`)}
    ${detail('כתובת למשלוח', esc(addr(o.shipping)))}
    ${detail('כתובת לחיוב', o.billing ? esc(addr(o.billing)) : 'זהה לכתובת המשלוח')}
  </table>
  ${contact}
  <p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #e4e2dd;color:#5f5f5c;font-size:13px;">${footer}</p>
</div></body></html>`;
}

function text({ intro, o, number, when, contact, footer }) {
  const c = o.customer;
  return [
    intro, '',
    `הזמנה ${number} · ${when}`, '',
    ...lines(o).map((l) => `${l.name} — ${l.detail} — ${l.price}`), '',
    `סכום ביניים: ${money(o.subtotal)}`,
    ...(o.discount ? [`הנחה (${o.discount.code}): −${money(o.discount.amount)}`] : []),
    'משלוח: חינם',
    `סה״כ לתשלום: ${money(o.total)}`, '',
    'פרטי ההזמנה',
    `שם: ${c.firstName} ${c.lastName}`,
    `טלפון: ${c.phone}`,
    `אימייל: ${c.email}`,
    `כתובת למשלוח: ${addr(o.shipping)}`,
    `כתובת לחיוב: ${o.billing ? addr(o.billing) : 'זהה לכתובת המשלוח'}`, '',
    contact, '',
    footer,
  ].join('\n');
}

// To the customer: the summary, and when the shop will be in touch to arrange payment.
export function customerEmail(o, number, date) {
  const by = contactBy(date);
  const when = israelDateTime(date);
  const weekend = by.weekend ? 'ההזמנה התקבלה בסוף השבוע, ולכן אטפל בה החל מיום ראשון. ' : '';
  const nextStep = `${weekend}אצור איתך קשר ${by.text} כדי להשלים את התשלום. התשלום אינו מתבצע באתר, וההזמנה תושלם לאחר התשלום.`;
  const parts = {
    o, number, when,
    footer: `${esc(SHOP.contactName)}<br>טלפון: <a href="tel:${SHOP.contactPhone}" dir="ltr" style="color:#5f5f5c;">${SHOP.contactPhone}</a><br>אימייל: <a href="mailto:${SHOP.contactEmail}" dir="ltr" style="color:#5f5f5c;">${SHOP.contactEmail}</a><br><a href="${SHOP.siteUrl}" dir="ltr" style="color:#5f5f5c;">${SHOP.siteUrl.replace('https://', '')}</a><br><br>${HOURS} לשאלות אפשר פשוט להשיב למייל הזה.`,
  };
  return {
    subject: `ההזמנה שלך התקבלה (${number})`,
    html: html({
      ...parts,
      intro: `<h1 style="font-size:22px;margin:14px 0 8px;">תודה על ההזמנה, ${esc(o.customer.firstName)}!</h1><p style="margin:0;">קיבלתי את ההזמנה שלך. ${esc(nextStep)}</p>`,
      contact: '',
    }),
    text: text({
      ...parts,
      intro: `תודה על ההזמנה, ${o.customer.firstName}!\nקיבלתי את ההזמנה שלך. ${nextStep}`,
      contact: '',
      footer: `${SHOP.contactName}\nטלפון: ${SHOP.contactPhone}\nאימייל: ${SHOP.contactEmail}\n${SHOP.siteUrl}\n\n${HOURS} לשאלות אפשר פשוט להשיב למייל הזה.`,
    }),
    contactBy: by,
  };
}

// To the shop: the same summary with the customer's contact details; "reply" goes to the customer.
export function shopEmail(o, number, date, termsAcceptedAt) {
  const by = contactBy(date);
  const when = israelDateTime(date);
  const c = o.customer;
  const todo = `לחזור ללקוח ${by.text} לתיאום התשלום.`;
  const consent = `הלקוח אישר את תקנון האתר (${israelDateTime(termsAcceptedAt)}).`;
  const parts = { o, number, when };
  return {
    subject: `הזמנה חדשה ${number}: ${c.firstName} ${c.lastName}, ${money(o.total)}`,
    html: html({
      ...parts,
      intro: `<h1 style="font-size:22px;margin:14px 0 8px;">הזמנה חדשה: ${esc(`${c.firstName} ${c.lastName}`)}</h1><p style="margin:0;">${esc(todo)}</p>`,
      contact: `<p style="margin:18px 0 0;"><a href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}" style="color:#141414;">התקשרות ללקוח</a> · <a href="mailto:${esc(c.email)}?subject=${encodeURIComponent(`ההזמנה שלך ${number}`)}" style="color:#141414;">מייל ללקוח</a></p>`,
      footer: `${esc(consent)}<br>השבה למייל הזה תגיע ללקוח.`,
    }),
    text: text({
      ...parts,
      intro: `הזמנה חדשה: ${c.firstName} ${c.lastName}\n${todo}`,
      contact: '',
      footer: `${consent}\nהשבה למייל הזה תגיע ללקוח.`,
    }),
  };
}
