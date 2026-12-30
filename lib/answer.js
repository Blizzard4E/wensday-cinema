import { neon } from '@neondatabase/serverless';
import { collect, toListings } from './collect.js';
import { savedTimes } from './saved.js';

const MINUTE = 60_000;
const QUICK = { pause: 0, backOff: 0, budget: 0, keepFor: Infinity, tooOld: Infinity }; // do not ask Legend at all

let shared = null;
export const fromEnv = () => (process.env.DATABASE_URL ? (shared ??= savedTimes(neon(process.env.DATABASE_URL))) : null);

const ageOf = (times) => Date.now() - (times?.checkedAt ?? 0);
const freshFor = (times) => (Object.values(times.sources).some((s) => s.error) ? 10 : 120) * MINUTE;

/** Ask every cinema, slowly, and save the result. Does nothing if times are fresh or someone else is on it. */
export async function refresh(saved, gather = collect) {
  if (!saved) return 'no database';
  const times = await saved.load();
  if (times && ageOf(times) < freshFor(times)) return 'still fresh';
  if (!(await saved.claim())) return 'already running';
  const next = await gather(times?.sources);
  await saved.save(next);
  return 'refreshed';
}

/** Visitors get the saved times at once. `later` keeps the slow part running after they are answered. */
export async function answer(saved, later, gather = collect) {
  const times = await saved?.load().catch((err) => { console.error('[saved times]', err.message); return null; });
  const usable = times && ageOf(times) < 36 * 60 * MINUTE;
  if (usable && ageOf(times) < freshFor(times)) return reply(times, freshFor(times) - ageOf(times));
  if (saved) later(refresh(saved, gather).catch((err) => console.error('[refresh]', err.message)));
  if (usable) return reply(times, MINUTE);
  // Nothing saved yet: show what the quick sources have while Legend is asked in the background.
  return reply(await gather({}, saved ? QUICK : undefined), saved ? MINUTE : 30 * MINUTE);
}

function reply(times, freshMs) {
  const listings = toListings(times);
  if (!listings.sources.some((s) => s.ok)) return new Response('No cinema site could be reached', { status: 502, headers: { 'cache-control': 'no-store' } });
  return Response.json(listings, {
    headers: {
      'cache-control': 'public, max-age=0, must-revalidate',
      // Vercel keeps this answer and gives it to every visitor.
      'vercel-cdn-cache-control': `public, s-maxage=${Math.max(60, Math.round(freshMs / 1000))}, stale-while-revalidate=86400`,
    },
  });
}
