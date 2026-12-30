import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, titleKey, sameMovie } from '../lib/merge.js';
import { cinemaDay, get, parseFormat } from '../lib/util.js';
import { parsePrime, splitTitle } from '../lib/sources/prime.js';
import { parseLocationPage, parseLocations } from '../lib/sources/merlmovie.js';
import { cleanName, handleGoing, startOf } from '../lib/going.js';
import { describe, showId, withPreview } from '../lib/share.js';
import { parseAttributes, parseCountry } from '../lib/sources/legend.js';

const same = (a, b) => sameMovie(titleKey(a), titleKey(b));

test('matches one film spelled differently', () => {
  assert.ok(same('Dune: Part Three', 'DUNE - Part 3'));
  assert.ok(same('Putri, Jangan Gentayangan Lagi', 'Putri Jangan Gentayangan Lagi'));
  assert.ok(same("Disney's Hexed", 'Hexed'));
});

test('keeps sequels and Khmer-only titles apart', () => {
  assert.ok(!same('The Angry Birds Movie 3', 'The Angry Birds Movie 2'));
  assert.ok(!same('Dune: Part Two', 'Dune: Part Three'));
  assert.ok(!same('នាងបទុម', 'ពុកម៉ែឈ្នះហើយ'));
});

test('splits Prime titles into English and Khmer', () => {
  assert.deepEqual(splitTitle('នាងបទុម (Neang Botum)'), { title: 'Neang Botum', khmer: 'នាងបទុម' });
  assert.equal(splitTitle('Taboo: The Silent Day/ ពិធីបុណ្យនេពី').title, 'Taboo: The Silent Day');
  assert.equal(splitTitle('Face/Off').title, 'Face/Off');
});

test('reads a Prime session link', () => {
  const { movies, showtimes } = parsePrime('<a href="/ShoppingCart/Index?EventId=9&ShowID=1&RatingDescription=G&RunTime=1 Hr 39 mins &ShowCategory=2D&ShowDate=12/31/2026 12:20:00 AM&TheatreName=Prime Cineplex Samai Square&EventName=Tom & Jerry&AuditoriumName=VIP Sweet Hall&Genre=Family&Subtitle=EN&occupancy=Available">');
  assert.equal(movies[0].title, 'Tom & Jerry');
  assert.equal(movies[0].runtime, 99);
  assert.equal(showtimes[0].start, '2026-12-30T17:20:00.000Z');
  assert.deepEqual(showtimes[0].extras, ['VIP Sweet']);
});

test('puts MerlMovie after-midnight shows on the next date, same cinema day', () => {
  const html = '<div class="movie"><p><img src="https://x/p.png" class="poster style=""><br>Hexed<br><span>104min</span></p><div class="time"><p>IMAX: 2D</p><div class="timetag"><a href="https://s/1" target="_blank">00:30</a><br><span class="langtag">en</span></div></div></div>';
  const { showtimes: [s] } = parseLocationPage(html, 'Sabay Cinema Sorya', '2026-12-30');
  assert.equal(s.start, '2026-12-30T17:30:00.000Z');
  assert.equal(cinemaDay(s.start), '2026-12-30');
  assert.equal(s.format, 'IMAX');
  assert.equal(s.lang, 'English');
});

test('reads formats and Legend attributes', () => {
  assert.deepEqual(parseFormat('VIP: infinity vision 2d'), { format: '2D', extras: ['VIP', 'Infinity Vision'] });
  assert.deepEqual(parseAttributes('4DX', ['IV', '4DX x 3D', 'Eng Lang', 'KH Sub']), { format: '4DX', extras: ['Infinity Vision', '3D'], lang: 'English', subs: ['Khmer'] });
});

test('reads the country a film was made in', () => {
  assert.equal(parseCountry('Country: Cambodia\n'), 'Cambodia');
  assert.equal(parseCountry('Country: Korean'), 'Korea');
  assert.equal(parseCountry(''), null);
});

test('fills in a missing language only when other cinemas agree', () => {
  const show = (cinema, lang) => ({ ref: 'a', cinema, start: '2026-12-31T10:00:00.000Z', format: '2D', extras: [], subs: [], lang });
  const langs = (...shows) => merge([{ data: { movies: [{ ref: 'a', title: 'Taboo' }], showtimes: shows } }]).showtimes.map((s) => s.lang);
  assert.deepEqual(langs(show('Legend Olympia', 'Khmer'), show('Prime Cineplex Samai Square', null)), ['Khmer', 'Khmer']);
  assert.ok(langs(show('Legend Olympia', 'Khmer'), show('Legend K Mall', 'English'), show('Prime Cineplex Samai Square', null)).includes(null));
});

test('retries a hiccup but never a rate limit', async (t) => {
  const calls = async (status) => {
    let n = 0;
    t.mock.method(globalThis, 'fetch', async () => { n++; return new Response('', { status }); });
    await assert.rejects(get('https://cinema.test/'));
    return n;
  };
  assert.equal(await calls(500), 2);
  assert.equal(await calls(429), 1);
});

test('a shared link describes its showing, even after it is delisted', () => {
  const s = { movie: 'dune', cinema: 'legend-olympia', start: '2026-12-31T17:30:00.000Z', format: 'ScreenX', extras: ['Atmos'] };
  s.id = showId(s);
  assert.equal(s.id, 'dune/legend-olympia/202701010030-screenx-atmos');
  const listings = { movies: [{ id: 'dune', title: 'Dune', runtime: 150, poster: 'https://x.test/p.png' }], cinemas: [{ id: 'legend-olympia', name: 'Legend Olympia' }], showtimes: [s] };
  const info = describe(`/s/${s.id}`, listings);
  assert.match(info.title, /^Dune · Fri,? 1 Jan, 12:30 AM$/);
  assert.equal(info.description, 'Legend Olympia · ScreenX, Atmos · ends around 3:00 AM');
  assert.equal(info.image, 'https://x.test/p.png');
  assert.equal(describe(`/s/${s.id}`, null).description, 'Legend Olympia · SCREENX ATMOS');
  assert.equal(describe('/s/nonsense', listings), null);
});

test('preview tags cannot be used to inject markup', () => {
  const html = withPreview('<head><!--preview--><title>x</title><!--/preview--></head>', { title: '"><script>$&', description: '<b>', image: null }, 'https://a.test/"');
  assert.ok(!/<script>|<b>|\/""/.test(html));
  assert.ok(!html.includes('<title>x</title>'));
});

test('names ignore capitals and stray spaces', () => {
  assert.deepEqual(cleanName('  DARA   Sok '), { name: 'DARA Sok', key: 'dara sok' });
  assert.equal(cleanName('សុខា').name, 'សុខា');
  for (const bad of ['', '   ', '!!!', 'x'.repeat(31), null, 5]) assert.equal(cleanName(bad), null);
});

test('the guest list refuses bad requests', async () => {
  const guests = { list: async () => ['Dara'], join: async () => {}, leave: async () => {} };
  const call = async (path, method = 'GET', body, g = guests) => (await handleGoing(new Request(`http://x/api/going/${path}`, { method, body, headers: { 'content-type': 'application/json' } }), g)).status;
  const soon = 'dune/legend-olympia/209912312100-2d';
  assert.equal(startOf('dune/legend-olympia/202612312100-2d'), Date.parse('2026-12-31T14:00:00Z'));
  assert.equal(await call(soon), 200);
  assert.equal(await call(soon, 'POST', '{"name":"Dara"}'), 200);
  assert.equal(await call(soon, 'POST', '{"name":" "}'), 400);
  assert.equal(await call(soon, 'POST', 'nope'), 400);
  assert.equal(await call('dune/legend-olympia/202001012100-2d', 'POST', '{"name":"Dara"}'), 409);
  assert.equal(await call('nonsense'), 404);
  assert.equal(await call(soon, 'PUT', '{}'), 405);
  assert.equal(await call(soon, 'GET', undefined, null), 503);
});

test('flags Legend times that come from the backup', () => {
  const html = '<div class="movie"><img src="https://x/p.png" class="poster style=""><br>Dune<br></p><div class="time"><p>2D</p><a href="https://s/1" target="_blank">10:30</a></div></div>';
  assert.equal(parseLocationPage(html, 'Legend Olympia', '2026-12-31').showtimes[0].backup, true);
  assert.equal(parseLocationPage(html, 'Sabay Cinema Sorya', '2026-12-31').showtimes[0].backup, undefined);
  assert.equal(parseLocations('<a href="/phnom_penh/locations/legend_noro_mall" x="">Legend\u00a0 Noro Mall</a>')[0].name, 'Legend Noro Mall');
});

test('merges sources without losing showings', () => {
  const show = (ref, cinema) => ({ ref, cinema, start: '2026-12-31T10:00:00.000Z', format: '2D', extras: [], subs: [] });
  const out = merge([
    { data: { movies: [{ ref: 'a', title: 'Neang Botum', runtime: 95 }], showtimes: [show('a', 'Legend Olympia')] } },
    { data: { movies: [{ ref: '7', title: 'Neang Botum', khmer: 'នាងបទុម', runtime: 93 }], showtimes: [show('7', 'Prime Cineplex Samai Square')] } },
  ]);
  assert.equal(out.movies.length, 1);
  assert.equal(out.movies[0].runtime, 95);
  assert.equal(out.movies[0].khmer, 'នាងបទុម');
  assert.equal(out.showtimes.length, 2);
});
