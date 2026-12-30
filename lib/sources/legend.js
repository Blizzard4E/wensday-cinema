// Legend Cinemas (and Fable): the public JSON feed that legend.com.kh itself loads.
import { get, parseFormat } from '../util.js';

const API = 'https://www.legend.com.kh/api/gummy/v1';
const OUTSIDE_PHNOM_PENH = /siem reap|sihanouk/i;

const LANG = { 'eng lang': 'English', 'ov eng': 'English', 'cant lang': 'Cantonese', 'kh lang': 'Khmer', 'ov kh': 'Khmer' };
const SUBS = { kh: 'Khmer', en: 'English', eng: 'English', ch: 'Chinese' };

export function parseAttributes(formatName, names) {
  const { format, extras } = parseFormat(formatName);
  const out = { format, extras, lang: null, subs: [] };
  for (const name of names) {
    const n = name.toLowerCase().trim();
    const sub = n.match(/^sub (\w+)$/) ?? n.match(/^(\w+) sub$/);
    const lang = LANG[n] ?? n.match(/^(\w+) lang$/)?.[1];
    if (sub) out.subs.push(SUBS[sub[1]] ?? sub[1].toUpperCase());
    else if (lang) out.lang = lang[0].toUpperCase() + lang.slice(1);
    else if (n === 'kh dub') out.lang = 'Khmer dub';
    else if (n === 'giantscre') extras.push('Giant Screen');
    else if (n === 'iv') extras.push('Infinity Vision');
    else if (/atmos/.test(n)) extras.push('Atmos');
    else if (/4dx x 3d/.test(n)) extras.push('3D');
    else if (n === 'regular' || n === format.toLowerCase() || /^h\d+$/.test(n) || /^[23]d/.test(n)) continue;
    else extras.push(name.trim());
  }
  out.extras = [...new Set(extras)];
  return out;
}

/** "Country: Korean" -> "Korea" */
export function parseCountry(description) {
  const name = description?.match(/country:\s*([^\n,;/]+)/i)?.[1].trim();
  if (!name) return null;
  return { korean: 'Korea', 'south korea': 'Korea', khmer: 'Cambodia', cambodian: 'Cambodia', us: 'USA', 'united states': 'USA', thai: 'Thailand', japanese: 'Japan', chinese: 'China', indonesian: 'Indonesia' }[name.toLowerCase()] ?? name;
}

// Legend answers "429, too many requests" when asked too fast. So: one question at a time with a
// pause, one patient retry, then stop. Every answer is kept, and the next run asks only for the rest.
const MINUTE = 60_000;
export const PACE = { pause: 700, backOff: 15_000, budget: 150_000, keepFor: 100 * MINUTE, tooOld: 26 * 60 * MINUTE };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function sessionsOf(cinemas, id, date) {
  const out = [];
  for (const c of cinemas) {
    if (OUTSIDE_PHNOM_PENH.test(c.name)) continue;
    for (const f of c.formats) for (const g of f.groups) {
      const attrs = parseAttributes(f.shortName, g.attributes.map((a) => a.shortName));
      for (const s of g.sessions) {
        out.push({ sid: s.vistaSessionId + s.vistaCinemaId, job: `${id}|${date}`, ref: id, cinema: c.name.trim(), start: s.startTime, ...attrs, url: `https://www.legend.com.kh/movies/${id}?date=${date}` });
      }
    }
  }
  return out;
}

/**
 * `previous` is what an earlier run returned, finished or not. A run that cannot finish throws,
 * with everything collected so far on `error.partial`.
 */
export async function fetchLegend(previous, pace = PACE) {
  const started = Date.now();
  let retried = false;
  const ask = async (path) => {
    if (Date.now() - started >= pace.budget) throw new Error('Legend is only partly loaded so far');
    try {
      const out = await get(API + path, { json: true });
      await wait(pace.pause);
      return out;
    } catch (err) {
      if (err.status !== 429 || retried) throw err;
      retried = true;
      await wait(pace.backOff);
      return ask(path);
    }
  };

  const fetched = { ...previous?.fetched }; // when each "movie|day" was last answered
  const movies = new Map((previous?.movies ?? []).map((m) => [m.ref, m]));
  let showtimes = previous?.showtimes ?? [];
  let jobs = previous?.jobs ?? null;
  let listedAt = previous?.listedAt ?? 0;
  let problem = null;
  try {
    if (!jobs || Date.now() - listedAt >= pace.keepFor) {
      const dates = (await ask('/movies/filter-date')).filter((d) => d.hasSession).map((d) => d.date);
      const listed = [];
      for (const date of dates) {
        const list = await ask(`/movies/now-showing?limit=100&offset=0&cinemaProvider=legend&date=${date}&sort=latest-released`);
        for (const m of list.rows) {
          movies.set(m.vistaFilmId, {
            ref: m.vistaFilmId,
            title: m.title.trim(),
            poster: `https://legen-digital-cdn.app.vista.co/media/entity/get/FilmPosterGraphic/${m.vistaFilmId}`,
            runtime: m.runTime || null,
            rating: m.rating || null,
            genre: m.genreName || null,
            country: parseCountry(m.ratingDescription),
          });
          listed.push(`${m.vistaFilmId}|${date}`);
        }
      }
      jobs = listed;
      listedAt = Date.now();
    }
    // Never-answered first, then the oldest answers.
    const due = jobs.filter((j) => !(Date.now() - fetched[j] < pace.keepFor)).sort((a, b) => (fetched[a] ?? 0) - (fetched[b] ?? 0));
    for (const job of due) {
      const [id, date] = job.split('|');
      const cinemas = await ask(`/movies/${id}/showtimes?cinemaProvider=legend&date=${date}`);
      showtimes = [...showtimes.filter((s) => s.job !== job), ...sessionsOf(cinemas, id, date)];
      fetched[job] = Date.now();
    }
  } catch (err) { problem = err; }

  const wanted = new Set(jobs ?? []);
  const listedMovies = new Set([...wanted].map((j) => j.split('|')[0]));
  const seen = new Set();
  const data = {
    listedAt,
    jobs,
    fetched: Object.fromEntries(Object.entries(fetched).filter(([j]) => wanted.has(j))),
    movies: [...movies.values()].filter((m) => listedMovies.has(m.ref)),
    showtimes: showtimes.filter((s) => wanted.has(s.job) && !seen.has(s.sid) && seen.add(s.sid)),
  };
  // Answers up to a day old for every movie and day still beat the backup.
  const complete = data.showtimes.length > 0 && [...wanted].every((j) => Date.now() - data.fetched[j] < pace.tooOld);
  if (!complete) throw Object.assign(problem ?? new Error('Legend returned no showtimes'), { partial: data });
  if (problem) console.warn('[legend] kept earlier answers:', problem.message);
  return data;
}
