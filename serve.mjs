// Minimal static server: `node serve.mjs` → http://localhost:3000  (`node serve.mjs dist` serves the build)
// Like the live site: /terms serves terms.html, and a print's address (/stages-of-sleep) serves index.html.
// POST /api/order runs api/order.js as Vercel does. ORDER_DRY_RUN=1 node serve.mjs: orders are checked
// but no email is sent (the emails are kept in memory, see GET /api/_sent).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), process.argv[2] || '.');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain',
};
const tryRead = async (f) => { try { return await readFile(f); } catch { return null; } };
const here = fileURLToPath(new URL('.', import.meta.url));
async function api(req, res) {
  const { POST } = await import(pathToFileURL(join(here, 'api', 'order.js')).href);
  const chunks = []; for await (const c of req) chunks.push(c);
  const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string'));
  if (!headers.has('x-forwarded-for')) headers.set('x-forwarded-for', req.socket.remoteAddress || '');
  const r = await POST(new Request('http://localhost' + req.url, { method: 'POST', headers, body: Buffer.concat(chunks) }));
  res.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
}
createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/api/order') {
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    try { await api(req, res); } catch (e) { console.error(e); res.writeHead(500).end(); }
    return;
  }
  if (path === '/api/_sent' && process.env.ORDER_DRY_RUN === '1') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(globalThis.__sentEmails || []));
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  let file = normalize(join(root, path));
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  let data = await tryRead(file);
  if (!data && !extname(file)) {
    data = await tryRead(file + '.html');
    if (data) file += '.html';
    else { file = join(root, 'index.html'); data = await tryRead(file); }
  }
  if (!data) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream' }).end(data);
}).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
