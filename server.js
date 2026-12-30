import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { getListings } from './lib/store.js';
import { describe, withPreview } from './lib/share.js';
import { handleGoing, handleHistory } from './lib/going.js';

try { process.loadEnvFile(new URL('./.env', import.meta.url)); } catch { /* no .env, so no guest list */ }

const PORT = process.env.PORT || 3000;
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const send = (status, type, body) => {
    const zip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache', vary: 'accept-encoding', ...(zip && { 'content-encoding': 'gzip' }) });
    res.end(zip ? gzipSync(body) : body);
  };
  try {
    if (pathname === '/api/listings') return send(200, 'application/json', JSON.stringify(await getListings()));
    if (pathname === '/api/ours') {
      const out = await handleHistory();
      return send(out.status, 'application/json', await out.text());
    }
    if (pathname.startsWith('/api/going/')) {
      const chunks = [];
      for await (const c of req) { chunks.push(c); if (chunks.length > 50) return send(413, 'text/plain', 'Too big'); }
      const out = await handleGoing(new Request(`http://localhost${pathname}`, { method: req.method, headers: { 'content-type': req.headers['content-type'] ?? '' }, body: chunks.length ? Buffer.concat(chunks) : undefined }), { listings: getListings });
      return send(out.status, 'application/json', await out.text());
    }
    if (/^\/[si]\//.test(pathname)) {
      const html = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');
      return send(200, 'text/html; charset=utf-8', withPreview(html, describe(pathname, await getListings()), `http://${req.headers.host}${pathname}`));
    }
    const file = FILES[/^\/ours(\/watched)?$/.test(pathname) ? '/' : pathname];
    if (!file) return send(404, 'text/plain', 'Not found');
    send(200, file[1], await readFile(new URL(`./public/${file[0]}`, import.meta.url)));
  } catch (err) {
    console.error(err);
    send(500, 'text/plain', 'Something went wrong');
  }
}).listen(PORT, () => {
  console.log(`Wensday cinema is running at http://localhost:${PORT}`);
  getListings();
});
