// Legend Cinemas (and Fable): the public JSON feed that legend.com.kh itself loads.
import { get, mapLimit, parseFormat } from '../util.js';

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

// Legend limits how fast one visitor may ask, so go two at a time with a short pause.
const PAUSE = 150;
const ask = async (path) => {
  const out = await get(API + path, { json: true });
  await new Promise((r) => setTimeout(r, PAUSE));
  return out;
};

export async function fetchLegend() {
  const dates = (await ask('/movies/filter-date')).filter((d) => d.hasSession).map((d) => d.date);
  const lists = await mapLimit(dates, 2, (date) =>
    ask(`/movies/now-showing?limit=100&offset=0&cinemaProvider=legend&date=${date}&sort=latest-released`));

  const movies = new Map();
  const jobs = [];
  lists.forEach((list, i) => {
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
      jobs.push({ id: m.vistaFilmId, date: dates[i] });
    }
  });

  const seen = new Set();
  const showtimes = [];
  const details = [...movies.values()];
  await mapLimit(jobs, 2, async ({ id, date }) => {
    const cinemas = await ask(`/movies/${id}/showtimes?cinemaProvider=legend&date=${date}`);
    for (const c of cinemas) {
      if (OUTSIDE_PHNOM_PENH.test(c.name)) continue;
      for (const f of c.formats) for (const g of f.groups) {
        const attrs = parseAttributes(f.shortName, g.attributes.map((a) => a.shortName));
        for (const s of g.sessions) {
          if (seen.has(s.vistaSessionId + s.vistaCinemaId)) continue;
          seen.add(s.vistaSessionId + s.vistaCinemaId);
          showtimes.push({ ref: id, cinema: c.name.trim(), start: s.startTime, ...attrs, url: `https://www.legend.com.kh/movies/${id}?date=${date}` });
        }
      }
    }
  }).catch((err) => {
    // Country and rating are still useful next to the backup's times.
    throw Object.assign(err, { movies: details });
  });
  if (!showtimes.length) throw new Error('Legend returned no showtimes');
  return { movies: details, showtimes };
}
