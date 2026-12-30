// Prime Cineplex: every bookable session is a link on the homepage, with its details in the query string.
import { get, decode, localToIso } from '../util.js';

const SITE = 'https://primecineplex.com';
const KHMER = /[\u1780-\u17ff]/;

/** "នាងបទុម (Neang Botum)" or "Paket Santet / ប្រអប់..." -> English title plus Khmer title. */
export function splitTitle(raw) {
  const clean = raw.replace(/[\u200b\u200c\u200d]/g, '').trim();
  if (!KHMER.test(clean)) return { title: clean, khmer: null };
  const parts = clean.split(/[()/]/).map((p) => p.trim()).filter(Boolean);
  const khmer = parts.find((p) => KHMER.test(p)) ?? null;
  return { title: parts.find((p) => !KHMER.test(p)) ?? clean, khmer };
}

export function parsePrime(html) {
  const posters = new Map();
  for (const [, id, src] of html.matchAll(/EventID=(\d+)"[^>]*>\s*<img[^>]*src="([^"]+)"/g)) posters.set(id, encodeURI(decode(src)));

  const movies = new Map();
  const showtimes = new Map();
  for (const [, href] of html.matchAll(/href="(\/ShoppingCart\/Index\?[^"]+)"/g)) {
    // Values are unescaped, so split on the known keys and not on every "&".
    const q = {};
    for (const part of decode(href).split('?').slice(1).join('?').split(/&(?=[A-Za-z]+=)/)) {
      const eq = part.indexOf('=');
      q[part.slice(0, eq).toLowerCase()] = part.slice(eq + 1).trim();
    }
    const when = q.showdate?.match(/^(\d+)\/(\d+)\/(\d{4}) (\d+):(\d+):\d+ (AM|PM)$/);
    if (!when || !q.eventid || !q.theatrename) continue;
    const [, mo, d, y, h, min, half] = when;
    const hour = (+h % 12) + (half === 'PM' ? 12 : 0);
    const run = q.runtime?.match(/(?:(\d+)\s*Hr)?\s*(?:(\d+)\s*min)?/i);
    if (!movies.has(q.eventid)) {
      movies.set(q.eventid, {
        ref: q.eventid,
        ...splitTitle(q.eventname),
        poster: posters.get(q.eventid) ?? null,
        runtime: run ? (+run[1] || 0) * 60 + (+run[2] || 0) || null : null,
        rating: q.ratingdescription || null,
        genre: q.genre || null,
      });
    }
    showtimes.set(q.showid, {
      ref: q.eventid,
      cinema: q.theatrename,
      start: localToIso(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`, `${String(hour).padStart(2, '0')}:${min}`),
      format: /3d/i.test(q.showcategory) ? '3D' : '2D',
      extras: /vip/i.test(q.auditoriumname) ? [q.auditoriumname.replace(/ hall$/i, '')] : [],
      lang: null,
      subs: { EN: ['English'], KH: ['Khmer'] }[q.subtitle] ?? [],
      url: encodeURI(SITE + decode(href)),
    });
  }
  return { movies: [...movies.values()], showtimes: [...showtimes.values()] };
}

export async function fetchPrime() {
  const html = await get(SITE + '/');
  const out = parsePrime(html);
  // Late at night the page can truly be empty. A page without its schedule markup is a real failure.
  if (!out.showtimes.length && !/fastschedule/.test(html)) throw new Error('Prime homepage layout has changed');
  return out;
}
