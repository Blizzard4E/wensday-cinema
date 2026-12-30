// Chat apps read a page's <meta> tags to build a link preview, and they never run its JavaScript.
// So a showing's page needs its poster, time and cinema written into the HTML before it is sent.
import { slug } from './util.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const local = (iso) => new Date(Date.parse(iso) + 7 * 3_600_000);
export const clock = (d) => `${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${d.getUTCHours() < 12 ? 'AM' : 'PM'}`;

/** dune-part-three/legend-olympia/202612312100-2d: still readable after the showing is over. */
export const showId = (s) => `${s.movie}/${s.cinema}/${local(s.start).toISOString().replace(/\D/g, '').slice(0, 12)}-${slug([s.format, ...s.extras].join(' '))}`;

/** The address the visitor asked for. vercel.json passes it along as ?path= when it hands over to a function. */
export function originalPath(req) {
  const url = new URL(req.url);
  return url.searchParams.get('path') ?? url.pathname;
}

const titled = (s) => s.split('-').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ');

/** Preview text for a link like /s/<movie>/<cinema>/<time>-<format>, or null if it is not one. */
export function describe(path, listings) {
  const m = path.match(/^\/[si]\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)-([a-z0-9-]+)\/?$/);
  if (!m) return null;
  const [, movieId, cinemaId, y, mo, d, h, min, format] = m;
  const start = new Date(Date.UTC(+y, mo - 1, +d, +h, +min));
  const show = listings?.showtimes.find((s) => s.id === path.slice(3).replace(/\/$/, ''));
  const movie = listings?.movies.find((x) => x.id === movieId);
  const cinema = listings?.cinemas.find((x) => x.id === cinemaId);
  const day = start.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  return {
    title: `${path.startsWith('/i/') ? 'Are you going? ' : ''}${movie?.title ?? titled(movieId)} · ${day}, ${clock(start)}`,
    description: [
      cinema?.name ?? titled(cinemaId),
      show ? [show.format, ...show.extras].join(', ') : format.replace(/-/g, ' ').toUpperCase(),
      movie?.runtime && `ends around ${clock(new Date(start.getTime() + movie.runtime * 60_000))}`,
    ].filter(Boolean).join(' · '),
    image: /^https:\/\//.test(movie?.poster ?? '') ? movie.poster : null,
  };
}

/** Swap the page's general preview tags for this showing's own. */
export function withPreview(html, info, url) {
  if (!info) return html;
  const tag = (name, value) => `<meta property="${name}" content="${esc(value)}">`;
  const tags = [
    `<title>${esc(info.title)}</title>`,
    `<meta name="description" content="${esc(info.description)}">`,
    tag('og:type', 'website'), tag('og:site_name', 'Wensday cinema'), tag('og:url', url),
    tag('og:title', info.title), tag('og:description', info.description),
    info.image && tag('og:image', info.image),
    `<meta name="twitter:card" content="${info.image ? 'summary_large_image' : 'summary'}">`,
  ].filter(Boolean).join('\n');
  return html.replace(/<!--preview-->[\s\S]*<!--\/preview-->/, () => tags);
}
