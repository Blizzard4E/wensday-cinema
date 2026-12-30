import { describe, originalPath, withPreview } from '../lib/share.js';

// Runs when someone opens a shared link, or when a chat app looks at it to build a preview.
export async function GET(req) {
  const { origin } = new URL(req.url);
  const path = originalPath(req);
  const ask = (p, ms) => fetch(new URL(p, origin), { signal: AbortSignal.timeout(ms) }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${p}`);
    return r;
  });
  const [html, listings] = await Promise.all([
    ask('/', 8000).then((r) => r.text()),
    ask('/api/listings', 8000).then((r) => r.json()).catch((err) => { console.error('[share]', err.message); return null; }),
  ]);
  return new Response(withPreview(html, describe(path, listings), origin + path), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
      // Without listings the preview has no poster, so do not keep that version.
      'vercel-cdn-cache-control': listings ? 'public, s-maxage=600' : 'no-store',
    },
  });
}
