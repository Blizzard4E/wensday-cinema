import { describe, withPreview } from '../../lib/share.js';

export const config = { path: ['/s/*', '/i/*'] };

// Runs when someone opens a shared link, or when a chat app looks at it to build a preview.
export default async (req) => {
  const url = new URL(req.url);
  const ask = (path, ms) => fetch(new URL(path, url.origin), { signal: AbortSignal.timeout(ms) }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${path}`);
    return r;
  });
  const [html, listings] = await Promise.all([
    ask('/', 8000).then((r) => r.text()),
    // Whoever shared the link just had the site open, so Netlify normally has this saved already.
    ask('/api/listings', 8000).then((r) => r.json()).catch((err) => { console.error(err); return null; }),
  ]);
  return new Response(withPreview(html, describe(url.pathname, listings), url.origin + url.pathname), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=0, must-revalidate',
      // Without listings the preview has no poster, so do not keep that version.
      'netlify-cdn-cache-control': listings ? 'public, max-age=600' : 'no-store',
    },
  });
};
