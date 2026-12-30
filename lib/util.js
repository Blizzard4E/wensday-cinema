const UA = 'Mozilla/5.0 (compatible; showtimes-fetcher/1.0)';

export async function get(url, { json = false, tries = 2 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} from ${new URL(url).host}`), { status: res.status });
      return json ? await res.json() : await res.text();
    } catch (err) {
      // 429 means "slow down", so asking again right away would only make it worse.
      if (i >= tries || err.status === 429) throw err;
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

/** Run fn over items a few at a time, so we stay gentle on the cinema sites. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = (s) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
    return String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1));
  });
export const text = (html) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Cambodia is UTC+7 all year, with no daylight saving.
const HOUR = 3_600_000;
export const localToIso = (day, hhmm) => new Date(`${day}T${hhmm.padStart(5, '0')}:00+07:00`).toISOString();
export const localDay = (ms) => new Date(ms + 7 * HOUR).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(day) + n * 24 * HOUR).toISOString().slice(0, 10);
/** A 00:30 show belongs to the night before, so a cinema day runs 5am to 5am. */
export const cinemaDay = (iso) => localDay(Date.parse(iso) - 5 * HOUR);

/** "VIP: infinity vision 2d" -> { format: '2D', extras: ['VIP', 'Infinity Vision'] } */
export function parseFormat(raw) {
  const s = raw.toLowerCase();
  const is3d = /3d/.test(s);
  const big = /imax/.test(s) ? 'IMAX' : /screen ?x/.test(s) ? 'ScreenX' : /4dx/.test(s) ? '4DX' : null;
  const extras = [];
  if (/\bvip\b/.test(s)) extras.push('VIP');
  if (/infinity vision/.test(s)) extras.push('Infinity Vision');
  if (/atmos/.test(s)) extras.push('Atmos');
  if (big && is3d) extras.push('3D');
  return { format: big ?? (is3d ? '3D' : '2D'), extras };
}
