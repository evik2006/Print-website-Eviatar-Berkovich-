// POST /api/order: the order form sends the order here; this sends two emails through Resend
// (resend.com): a confirmation to the customer and the order to the shop.
//
// Settings (Vercel → the project → Settings → Environment Variables):
//   RESEND_API_KEY  the Resend API key (required; "Sending access" to prints.eviatarberkovich.com)
//   ORDER_FROM      optional sender, default "Eviatar Berkovich Prints <orders@prints.eviatarberkovich.com>"
//   ORDER_TO        optional, where orders go, default SHOP.contactEmail
//
// Spam protection: a hidden field people never fill in, a minimum time on the form, a check that
// the request comes from the site, a limit of orders per visitor, and the server checks every field
// and prices the order itself from the catalogue (prints.js).
import { randomInt } from 'node:crypto';
import { SHOP } from '../prints.js';
import { checkOrder, orderNumber, customerEmail, shopEmail } from './_order.js';

const FROM = process.env.ORDER_FROM || 'Eviatar Berkovich Prints <orders@prints.eviatarberkovich.com>';
const TO = process.env.ORDER_TO || SHOP.contactEmail;
const MIN_FORM_MS = 3000;          // faster than any person can fill in the form
const LIMIT = { count: 5, ms: 15 * 60 * 1000 };   // orders per visitor (IP) per 15 minutes

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

// Per server instance: enough against a bot hammering the form.
const recent = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < LIMIT.ms);
  if (list.length >= LIMIT.count) { recent.set(ip, list); return true; }
  list.push(now);
  recent.set(ip, list);
  if (recent.size > 5000) recent.clear();
  return false;
}

function fromSite(request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const { hostname } = new URL(origin);
    return hostname === new URL(SHOP.siteUrl).hostname || hostname.endsWith('.vercel.app') || hostname === 'localhost';
  } catch { return false; }
}

async function send(email) {
  if (process.env.ORDER_DRY_RUN === '1') {   // local testing: nothing is sent
    globalThis.__sentEmails = [...(globalThis.__sentEmails || []), email];
    return true;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': email.key },
    body: JSON.stringify({ from: FROM, to: [email.to], reply_to: email.replyTo, subject: email.subject, html: email.html, text: email.text }),
  });
  if (!res.ok) console.error('order email failed', email.key, res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

export async function POST(request) {
  if (!fromSite(request)) return json(403, { error: 'origin' });
  const raw = await request.text();
  if (raw.length > 20000) return json(413, { error: 'invalid' });
  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'invalid' }); }

  // The hidden field is filled in: a bot. Looks like success, sends nothing.
  if (body.website) return json(200, { ok: true, number: 'EB-000000-0000', contactBy: '', weekend: false });
  if (!(Number(body.elapsed) >= MIN_FORM_MS)) return json(400, { error: 'too-fast' });
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';
  if (tooMany(ip)) return json(429, { error: 'rate' });

  const checked = checkOrder(body);
  if (checked.error) return json(400, checked);
  if (body.termsAccepted !== true) return json(400, { error: 'invalid', field: 'terms' });
  if (!process.env.RESEND_API_KEY && process.env.ORDER_DRY_RUN !== '1') {
    console.error('order: RESEND_API_KEY is not set');
    return json(503, { error: 'send' });
  }

  const { order } = checked;
  const now = new Date();
  const number = orderNumber(now, randomInt(10000));
  // The shop's copy first: the order only counts as received once the shop has it.
  const shop = shopEmail(order, number, now, now);
  const shopSent = await send({ key: `${number}-shop`, to: TO, replyTo: order.customer.email, ...shop });
  if (!shopSent) return json(502, { error: 'send' });
  const mine = customerEmail(order, number, now);
  const customerSent = await send({ key: `${number}-customer`, to: order.customer.email, replyTo: TO, ...mine });
  console.log('order', number, customerSent ? 'sent' : 'customer email failed');
  return json(200, { ok: true, number, contactBy: mine.contactBy.text, weekend: mine.contactBy.weekend, customerSent });
}
