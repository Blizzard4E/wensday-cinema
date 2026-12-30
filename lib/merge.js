import { slug, cinemaDay } from './util.js';
import { showId } from './share.js';

const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, ii: 2, iii: 3, iv: 4, vi: 6, vii: 7, viii: 8, ix: 9 };

/** Spelling-proof key: "Dune: Part Three" and "DUNE - Part 3" both become "dune part 3". */
export function titleKey(title) {
  const words = title
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/\b(2d|3d|4dx|imax|screenx)\b/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|disneys|marvels) /, '')
    .split(' ')
    .map((w) => NUMBERS[w] ?? w);
  return words.join(' ') || title;
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

/** Forgive small typos, but never treat a sequel as the same film. */
export function sameMovie(a, b) {
  if (a === b) return true;
  const digits = (s) => s.replace(/\D+/g, ' ').trim();
  const longest = Math.max(a.length, b.length);
  return digits(a) === digits(b) && longest >= 8 && distance(a, b) / longest <= 0.12;
}

const chainOf = (name) => (/^prime/i.test(name) ? 'Prime' : /^sabay/i.test(name) ? 'Sabay' : /^fable/i.test(name) ? 'Fable' : /^legend/i.test(name) ? 'Legend' : 'Other');
const shortName = (name) => name.replace(/^(Prime Cineplex|Sabay Cinema|Legend) /, '').replace(/^Aeon Phnom Penh$/, 'Aeon 1 (Phnom Penh)').replace(/^Fable By Legend$/, 'Fable');

/** Sources come in order of trust: the first one to know a detail wins. */
export function merge(sources) {
  const movies = new Map();
  const cinemas = new Map();
  const showtimes = [];

  for (const { data } of sources) {
    if (!data) continue;
    const idByRef = new Map();
    for (const m of data.movies) {
      const key = titleKey(m.title);
      const known = [...movies.values()].find((x) => sameMovie(x.key, key));
      const movie = known ?? { id: slug(m.title) || `m-${m.ref}`, key };
      for (const f of ['title', 'khmer', 'poster', 'runtime', 'rating', 'genre', 'country', 'rt']) movie[f] ??= m[f] ?? null;
      if (!known) movies.set(movie.id, movie);
      idByRef.set(m.ref, movie.id);
    }
    for (const { ref, cinema, job, sid, ...show } of data.showtimes) {
      const id = slug(cinema);
      if (!cinemas.has(id)) cinemas.set(id, { id, name: cinema, short: shortName(cinema), chain: chainOf(cinema) });
      showtimes.push({ movie: idByRef.get(ref), cinema: id, day: cinemaDay(show.start), ...show });
    }
  }

  // Prime does not list the spoken language. Fill it in when every other cinema agrees on it.
  const spoken = new Map();
  for (const s of showtimes) if (s.lang) spoken.set(s.movie, (spoken.get(s.movie) ?? new Set()).add(s.lang.split(' ')[0]));
  for (const s of showtimes) if (!s.lang && spoken.get(s.movie)?.size === 1) [s.lang] = spoken.get(s.movie);

  for (const s of showtimes) s.id = showId(s);
  showtimes.sort((a, b) => a.start.localeCompare(b.start));
  const used = new Set(showtimes.map((s) => s.movie));
  return {
    movies: [...movies.values()].filter((m) => used.has(m.id)).map(({ key, ...m }) => m),
    cinemas: [...cinemas.values()].sort((a, b) => a.chain.localeCompare(b.chain) || a.short.localeCompare(b.short)),
    showtimes,
  };
}
