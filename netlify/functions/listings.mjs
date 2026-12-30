import { collect, toListings } from '../../lib/collect.js';

export const config = { path: '/api/listings' };

// Netlify keeps the answer and shares it with every visitor, so the cinema sites are asked about
// once an hour. After that, visitors still get the old answer at once while a new one is fetched.
export default async () => {
  const listings = toListings(await collect());
  const working = listings.sources.filter((s) => s.ok).length;
  if (!working) return new Response('No cinema site could be reached', { status: 502, headers: { 'cache-control': 'no-store' } });
  const fresh = working === listings.sources.length ? 3600 : 900;
  return Response.json(listings, {
    headers: {
      'cache-control': 'public, max-age=0, must-revalidate',
      'netlify-cdn-cache-control': `public, durable, max-age=${fresh}, stale-while-revalidate=86400`,
    },
  });
};
