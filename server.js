import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { getListings } from './lib/store.js';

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
    const file = FILES[pathname];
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
