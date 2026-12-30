// MerlMovie (cambodiamovietimes.com): read one page per cinema per day. It is how we get Sabay.
import { get, mapLimit, text, decode, localDay, localToIso, addDays, parseFormat } from '../util.js';

const SITE = 'https://www.cambodiamovietimes.com';
const CITY = '/phnom_penh';
const LANG = { en: 'English', kh: 'Khmer', th: 'Thai', cn: 'Chinese', kr: 'Korean', jp: 'Japanese' };
// Only used when Legend's own feed is down, so saved cinemas keep the same name.
const LEGEND_NAMES = {
  'Fable Cinema': 'Fable By Legend',
  'Legend Boeung Snor': 'Legend Boeng Snor',
  'Legend Meanchey': 'Legend Mean Chey',
  'Legend Midtown Mall': 'Legend Midtown',
  'Legend Noro Mall': 'Legend Noro Lane',
  'Legend Premium Exchange Square': 'Legend Exchange Square',
  'Legend Sen Sok': 'Legend SenSok',
};
export const isLegend = (name) => /^(legend|fable)/i.test(name);

export function parseLocations(html) {
  return [...html.matchAll(/href="\/phnom_penh\/locations\/([a-z0-9_]+)[^"]*"[^>]*>([^<]+)</g)].map(([, id, name]) => ({ id, name: decode(name).replace(/\s+/g, ' ').trim() }));
}

export function parseLocationPage(html, cinema, day) {
  const movies = [];
  const showtimes = [];
  for (const block of html.split('<div class="movie">').slice(1)) {
    const [head, times = ''] = block.split('<div class="time">');
    // The title is the bare text between the poster and the next tag.
    const title = decode(head.match(/class="poster[^>]*>(?:<\/a>)?<br>([^<]+)/)?.[1] ?? '').trim();
    if (!title) continue;
    const score = text(head).match(/(\d+)%/);
    movies.push({
      ref: title,
      title,
      poster: head.match(/<img src="(https:[^"]+)"/)?.[1] ?? null,
      runtime: +(head.match(/(\d+)min/)?.[1] ?? 0) || null,
      rt: score ? { score: +score[1], url: head.match(/href="(https:\/\/www\.rottentomatoes\.com[^"]+)"/)?.[1] ?? null } : null,
    });
    let fmt = parseFormat('2D');
    for (const t of times.matchAll(/<p>([^<]*)<\/p>|<a href="([^"]+)"[^>]*>(\d{1,2}:\d{2})<\/a>(?:<br><span class="langtag">([^<]*))?/g)) {
      if (t[1] !== undefined) { fmt = parseFormat(t[1]); continue; }
      const lang = (t[4] ?? '').trim();
      const realDay = +t[3].split(':')[0] < 5 ? addDays(day, 1) : day;
      showtimes.push({ ref: title, cinema, start: localToIso(realDay, t[3]), ...fmt, lang: LANG[lang] ?? (lang || null), subs: [], url: decode(t[2]), ...(isLegend(cinema) && { backup: true }) });
    }
  }
  return { movies, showtimes };
}

export async function fetchMerl({ includeLegend = false } = {}) {
  const today = localDay(Date.now());
  const locations = parseLocations(await get(SITE + CITY)).filter((l) => includeLegend || !isLegend(l.name));
  if (!locations.length) throw new Error('MerlMovie page layout has changed');
  const jobs = locations.flatMap((l) => [0, 1, 2].map((n) => ({ ...l, n })));
  const pages = await mapLimit(jobs, 4, async ({ id, name, n }) =>
    parseLocationPage(await get(`${SITE}${CITY}/locations/${id}${n ? `/+${n}day` : ''}`), LEGEND_NAMES[name] ?? name, addDays(today, n)));
  return { movies: pages.flatMap((p) => p.movies), showtimes: pages.flatMap((p) => p.showtimes) };
}
