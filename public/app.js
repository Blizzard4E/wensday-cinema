const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const https = (u) => (/^https?:\/\//.test(u ?? '') ? esc(u) : '');

// ---------- Settings, saved on this device ----------
const LEEWAY = 20; // ending this many minutes late still counts as perfect
const DEFAULTS = {
  brands: ['Prime', 'Legend', 'Sabay', 'Fable'],
  branches: ['prime-cineplex-samai-square', 'prime-cineplex-tl-sky-mall'],
  mine: ['prime-cineplex-samai-square', 'legend-olympia', 'sabay-cinema-aeon-phnom-penh', 'sabay-cinema-aeon-sen-sok'],
  ideal: { on: true, from: 540, to: 840, end: 1020, types: ['2D', '3D'] }, // minutes after midnight
  skipCountries: ['Cambodia'],
  skipDubs: true,
  hidePremium: false,
};
let saved = {};
try { saved = JSON.parse(localStorage.getItem('wensday-settings')) ?? {}; } catch { /* start fresh */ }
const prefs = { ...structuredClone(DEFAULTS), ...saved, ideal: { ...DEFAULTS.ideal, ...saved.ideal } };
const save = () => { try { localStorage.setItem('wensday-settings', JSON.stringify(prefs)); } catch { /* private mode */ } };

/** The showing in the address bar, such as /s/dune-part-three/legend-olympia/202612312100-2d */
const routeId = () => location.pathname.match(/^\/[si]\/(.+?)\/?$/)?.[1] ?? null;
/** Ask "Are you going?" on /i/ links, and on any link to a showing someone already invited people to. */
const isInvite = () => location.pathname.startsWith('/i/') || guests.invited;
/** /ours lists our invites, /ours/watched is who watched what. */
const isOurs = () => /^\/ours(\/watched)?\/?$/.test(location.pathname);
let listScroll = 0;
let backdropOf = null;

const view = { day: null, movie: null, place: prefs.mine.length ? 'mine' : 'all', time: '', format: '' };
let data = null;
let loadedAt = 0;

// ---------- Rules ----------
const isPremium = (s) => /IMAX|ScreenX|4DX/.test(s.format) || s.extras.some((x) => x !== '3D');
const isDub = (s) => /^Khmer/.test(s.lang ?? '') && !!s.movie.country && s.movie.country !== 'Cambodia';
/** Khmer-spoken with no country given: it is Cambodian or a dub, so skip it when both are skipped. */
const isKhmerEitherWay = (s) => !s.movie.country && /^Khmer/.test(s.lang ?? '') && prefs.skipDubs && prefs.skipCountries.includes('Cambodia');
const isSkipped = (s) => isKhmerEitherWay(s) || prefs.skipCountries.includes(s.movie.country) || (prefs.skipDubs && isDub(s));
const isPerfect = (s) => {
  const w = prefs.ideal;
  // Backup times can be off and do not say if a hall is Gold or ScreenX, so never call one perfect.
  return w.on && !s.backup && s.min >= w.from && s.min <= w.to && s.movie.runtime > 0
    && s.min + s.movie.runtime <= w.end + LEEWAY && w.types.includes(isPremium(s) ? 'premium' : s.format);
};
const rank = (s) => (isPerfect(s) ? 0 : isPremium(s) ? 2 : 1);
const TIMES = { '': ['Any time', () => true], am: ['Before noon', (m) => m < 720], pm: ['Noon to 5 PM', (m) => m >= 720 && m < 1020], eve: ['After 5 PM', (m) => m >= 1020], late: ['After 9 PM', (m) => m >= 1260] };

const place = (list, x) => { const i = list.indexOf(x); return i < 0 ? 999 : i; };
/** Two layers: brand order first, then the order of branches inside that brand. */
const byPriority = (a, b) => place(prefs.brands, a.chain) - place(prefs.brands, b.chain)
  || place(prefs.branches, a.id) - place(prefs.branches, b.id)
  || prefs.mine.includes(b.id) - prefs.mine.includes(a.id)
  || a.short.localeCompare(b.short);

// ---------- Words ----------
const clock = (min) => { const h = Math.floor(min / 60) % 24; return `${h % 12 || 12}:${String(min % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const dayName = (d) => new Date(`${d}T00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const fullName = (c) => (c.chain === 'Fable' || c.chain === 'Other' ? c.short : `${c.chain} ${c.short}`);
const about = (m) => [m.runtime && `${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m`, m.rating, m.genre?.split(/[;,]\s*/).slice(0, 2).join(', '), m.country, m.rt && `${m.rt.score}% on Rotten Tomatoes`].filter(Boolean).map(esc).join(' · ');
const groupBy = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return [...m]; };
const option = (v, label, now) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(label)}</option>`;

// ---------- Drawings ----------
const LOGO = '<svg viewBox="50 105 540 415" role="img" aria-label="Wensday cinema"><path d="M147 116v28c-24 0-31 10-31 32v92c0 26-10 40-32 46 22 6 32 20 32 46v92c0 22 7 32 31 32v28c-45 0-65-18-65-58v-94c0-22-7-32-27-32v-28c20 0 27-10 27-32v-94c0-40 20-58 65-58z"/><path d="M488 116v28c24 0 31 10 31 32v92c0 26 10 40 32 46-22 6-32 20-32 46v92c0 22-7 32-31 32v28c45 0 65-18 65-58v-94c0-22 7-32 27-32v-28c-20 0-27-10-27-32v-94c0-40-20-58-65-58z"/><path d="M174 176h38l39 250 47-250h41l47 250 39-250h37l-49 282h-51l-44-240-46 240h-49z"/></svg>';
const tile = (fill, art) => `<svg class="badge" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="8" fill="${fill}"/>${art}</svg>`;
const S_MARK = 'd="M19.3 4.5Q21.9 7.6 19.5 10.5L16.4 13.6Q15.2 15 16.4 16.6L17.9 18.1L14.9 21.1L11.6 17.9Q9.3 15.1 11.6 12.2Z"';
const GRADIENT = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><linearGradient id="sabay" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#7b3a8c"/><stop offset=".5" stop-color="#d63a32"/><stop offset="1" stop-color="#efb93f"/></linearGradient></svg>';
const BADGES = {
  Legend: tile('#c4161c', '<path fill="#fff" d="M8.500 8.500h5.600v14.700h13.900v4.300H8.500z"/>'),
  Sabay: tile('url(#sabay)', `<path fill="#fff" ${S_MARK}/><path fill="#fff" transform="rotate(180 18 18)" ${S_MARK}/>`),
  Prime: tile('#0c0c0c', '<g fill="#fcc419" stroke="#fcc419" stroke-linejoin="round"><path stroke-width=".8" fill-rule="evenodd" transform="matrix(1 0 -.2 1 4.400 0)" d="M11.500 9.500h9.300a6.500 6.500 0 0 1 0 13h-4.300v6h-5zM16.500 13.700v4.600h3.900a2.300 2.300 0 0 0 0-4.600z"/><path stroke-width=".4" d="M7 4.200l.970 2.070 2.270.290-1.670 1.560.420 2.250L7 9.270l-1.990 1.100.420-2.250L3.760 6.560l2.270-.290z"/></g>'),
  Fable: tile('#fff', '<path fill="#111" d="M9 8h17v7h-2q-.6-2.6-3.5-2.6H16v4h3.5q1.3 0 1.7-1.7h1.5v7.5h-1.5q-.4-1.8-1.7-1.8H16v3.5q0 2 2.5 2.5V28H9v-1.6q2-.5 2-2.5V12.1q0-2-2-2.5z"/><path fill="#f7931e" d="M23 24q4-1.500 6 1.800-3.500.7-6 .2z"/>'),
};
const badge = (chain) => BADGES[chain] ?? tile('#48444f', '');

// ---------- Motion ----------
// The page is redrawn on every change. To make that feel continuous, we note where each
// [data-flip] element was, then glide it from there to its new spot. New ones fade in.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.22,1,.36,1)';

function glide(root, redraw) {
  const old = new Map([...root.querySelectorAll('[data-flip]')].map((el) => [el.dataset.flip, el.getBoundingClientRect()]));
  redraw();
  if (calm.matches) return;
  let fresh = 0;
  // Measure everything first, then animate, so moving a parent cannot skew its children.
  const moves = [...root.querySelectorAll('[data-flip]')].map((el) => {
    const now = el.getBoundingClientRect();
    const up = el.parentElement.closest('[data-flip]');
    return { el, now, was: old.get(el.dataset.flip), up: up && old.get(up.dataset.flip), upNow: up?.getBoundingClientRect() };
  });
  for (const { el, now, was, up, upNow } of moves) {
    if (was) {
      const x = was.left - now.left - (up ? up.left - upNow.left : 0);
      const y = was.top - now.top - (up ? up.top - upNow.top : 0);
      const size = el.dataset.flip.startsWith('art:') && now.width ? was.width / now.width : 1;
      if (Math.abs(x) + Math.abs(y) > 1 || size !== 1) el.animate([{ transformOrigin: '0 0', transform: `translate(${x}px,${y}px) scale(${size})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: size === 1 ? 420 : 560, easing: EASE });
    } else if (el.dataset.flip.startsWith('art:')) {
      continue; // its button already fades in
    } else if (now.top < innerHeight && now.bottom > 0) {
      el.animate([{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: Math.min(fresh++ * 22, 420), easing: EASE, fill: 'backwards' });
    }
  }
}

// ---------- Page ----------
function card(s) {
  const best = isPerfect(s);
  const extras = [s.format, ...s.extras].join(' · ');
  const tip = [s.lang && `Spoken: ${s.lang}`, s.subs.length && `Subtitles: ${s.subs.join(', ')}`].filter(Boolean).join('. ');
  const cls = ['t', isPremium(s) && 'px', prefs.ideal.on && (best ? 'best' : 'dim')].filter(Boolean).join(' ');
  return `<a class="${cls}" data-flip="t:${esc([s.movie.id, s.cinema.id, s.start, extras, s.url].join('|'))}" href="/s/${esc(s.id)}" data-show="${esc(s.id)}" title="${esc(tip)}">${best ? '<b role="img" aria-label="Perfect time">★</b>' : ''}${clock(s.min)}<small>${esc(extras)}</small>${s.movie.runtime ? `<small>ends ${clock(s.min + s.movie.runtime)}</small>` : ''}</a>`;
}

function draw() {
  if (data) glide($('#app'), render);
}

const FULL_DAY = { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' };

function render() {
  const id = routeId();
  if (id) renderShow(id); else if (isOurs()) renderOurs(); else renderList();
}

/** One showing on its own page: what a shared link opens. */
function renderShow(id) {
  const s = data.showtimes.find((x) => x.id === id);
  const movie = s?.movie ?? data.movies.find((m) => m.id === id.split('/')[0]);
  const back = '<button id="back" data-do="back" data-flip="back">‹ All movies</button>';
  document.title = s ? `${s.movie.title} at ${fullName(s.cinema)}` : 'Wensday cinema';
  if (!s) {
    $('#app').innerHTML = `${GRADIENT}<div class="wrap show">${back}<div class="gone" data-flip="gone"><h1>This showing isn’t listed any more</h1><p>It may have finished, or the cinema changed its times.${movie ? ` ${esc(movie.title)} still has other showings.` : ''}</p>${movie ? `<button class="main" data-do="other" data-id="${esc(movie.id)}">See other times</button>` : ''}</div></div>`;
    return;
  }
  // The real calendar date: a 12:30 AM showing belongs to the next day.
  const date = new Date(s.startMs + 7 * 3600000).toLocaleDateString('en-GB', FULL_DAY);
  const facts = [
    ['Format', [s.format, ...s.extras].join(' · ')],
    ['Ends', s.movie.runtime && `Around ${clock(s.min + s.movie.runtime)}, plus ads and trailers`],
    ['Spoken', s.lang],
    ['Subtitles', s.subs.join(', ')],
  ].filter(([, v]) => v);
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.cinema.name} Phnom Penh`)}`;
  $('#app').innerHTML = `${GRADIENT}<div class="wrap show">${back}
    <article>
      <div class="poster" data-flip="art:${esc(s.movie.id)}">${s.movie.poster ? `<img src="${https(s.movie.poster)}" alt="Poster for ${esc(s.movie.title)}">` : '<div class="blank"></div>'}</div>
      <div class="info">
        <h1 data-flip="d1">${esc(s.movie.title)}</h1><p class="muted" data-flip="d2">${about(s.movie)}</p>
        <p class="when" data-flip="d3">${clock(s.min)}<span>${date}</span></p>
        ${isPerfect(s) ? '<p class="fits" data-flip="d4"><span aria-hidden="true">★</span> Fits your perfect time</p>' : ''}
        <h2 data-flip="d5">${badge(s.cinema.chain)}<span>${esc(fullName(s.cinema))}</span><a href="${esc(map)}" target="_blank" rel="noopener noreferrer">Map</a></h2>
        ${s.backup ? `<p class="oops">Legend’s site isn’t answering, so this time comes from another listing. Check it with ${esc(s.cinema.chain)} before you go.</p>` : ''}
        <div id="guests" data-flip="d8"></div>
        <dl data-flip="d6">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        <div class="acts" data-flip="d7"><button class="main" id="invite" data-do="invite"${s.startMs > Date.now() ? '' : ' hidden'}>Invite friends</button><button class="btn" id="share" data-do="share">Just share</button>${s.startMs > Date.now() ? `<a class="btn" href="${https(s.url)}" target="_blank" rel="noopener noreferrer">Book at ${esc(s.cinema.chain)}</a>` : '<span class="muted">This showing has already started.</span>'}</div>
      </div>
    </article></div>`;
  if (guests.id !== id) { Object.assign(guests, { id, people: null, invited: false, error: '', asking: false, busy: false }); loadGuests(); }
  renderGuests();
}

// ---------- Who is going ----------
let myName = '';
try { myName = localStorage.getItem('wensday-name') ?? ''; } catch { /* private mode */ }
const guests = { id: null, people: null, invited: false, error: '', asking: false, busy: false };
const sameName = (a, b) => a.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() === b.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

function renderGuests() {
  const box = $('#guests');
  if (!box) return;
  const { people, error, asking, busy } = guests;
  const s = data.showtimes.find((x) => x.id === guests.id);
  const open = isInvite() && s?.startMs > Date.now();
  $('#share').hidden = open; // the invite button already shares it
  const mine = myName && people?.find((p) => sameName(p, myName));
  const ask = !open || !people ? '' : mine
    ? `<p class="yes" data-flip="g-yes">You’re going, ${esc(mine)}! <button id="g-no" data-do="no"${busy ? ' disabled' : ''}>Can’t make it</button></p>`
    : asking
      ? `<form id="g-form" data-flip="g-form"><label for="g-name">Your name</label><div><input id="g-name" maxlength="30" autocomplete="nickname" required value="${esc(myName)}"><button class="main"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : 'I’m in'}</button></div></form>`
      : '<div class="ask" data-flip="g-ask"><strong>Are you going?</strong><button class="main" id="g-yes" data-do="yes">Yes</button></div>';
  const list = people?.length
    ? `<h3 data-flip="g-count">${people.length} going</h3><ul>${people.map((p) => `<li data-flip="g:${esc(p.toLowerCase())}">${esc(p)}</li>`).join('')}</ul>`
    : open && people ? '<p class="muted">Nobody yet. Be the first!</p>' : '';
  box.className = ask || list || (error && isInvite()) ? 'on' : '';
  box.innerHTML = `${ask}${error && isInvite() ? `<p class="oops" role="alert">${esc(error)}</p>` : ''}${list}`;
}
const updateGuests = () => { const box = $('#guests'); if (box) glide(box, renderGuests); };

async function callGuests(method, name) {
  const { id } = guests;
  let next;
  try {
    const res = await fetch(`/api/going/${id}`, name === undefined ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const body = await res.json();
    next = res.ok ? { people: body.people, invited: body.invited, error: '' } : { error: body.error };
  } catch { next = { error: 'Couldn’t reach the guest list. Check your connection.' }; }
  if (guests.id !== id) return false; // moved to another showing meanwhile
  Object.assign(guests, next, { busy: false });
  return !next.error;
}
async function loadGuests() {
  await callGuests('GET');
  if (!guests.asking && !guests.busy) updateGuests();
}
async function answer(method, name) {
  if (guests.busy) return;
  if (method === 'POST') { myName = name.trim().replace(/\s+/g, ' '); try { localStorage.setItem('wensday-name', myName); } catch { /* private mode */ } }
  guests.busy = true;
  renderGuests();
  if (await callGuests(method, name)) guests.asking = false;
  updateGuests();
}
// Pick up friends' answers while the page is open.
setInterval(() => { if (!document.hidden && routeId() && guests.people && !guests.asking && !guests.busy) loadGuests(); }, 30_000);

// ---------- Our movies ----------
const ours = { showings: null, error: '' };
const thumb = (m) => (m.poster ? `<img src="${https(m.poster)}" alt="" loading="lazy">` : '<div class="blank"></div>');
const nameTag = (p) => `<li>${esc(p.name)}</li>`;

async function loadOurs() {
  try {
    const res = await fetch('/api/ours');
    const body = await res.json();
    Object.assign(ours, res.ok ? { showings: body.showings, error: '' } : { error: body.error });
  } catch { ours.error = 'Couldn’t load our movies. Check your connection.'; }
  if (isOurs()) draw();
}

function renderOurs() {
  document.title = 'Our movies';
  const watched = /watched/.test(location.pathname);
  const all = (ours.showings ?? []).map((s) => ({ ...s, startMs: Date.parse(s.start) }));
  const tab = (path, label, on) => `<a href="${path}" data-show${on ? ' aria-current="page"' : ''}>${on ? '<i class="pill" data-flip="pill"></i>' : ''}<span>${label}</span></a>`;
  const body = ours.error ? `<p class="oops" role="alert">${esc(ours.error)}</p>`
    : !ours.showings ? '<p class="muted">Loading…</p>'
      : watched ? watchedList(all.filter((s) => s.startMs <= Date.now())) : comingUp(all.filter((s) => s.startMs > Date.now()));
  $('#app').innerHTML = `${GRADIENT}<div class="wrap show ours"><button id="back" data-do="back" data-flip="back">‹ All movies</button>
    <h1 data-flip="ours">Our movies</h1>
    <nav class="tabs">${tab('/ours', 'Coming up', !watched)}${tab('/ours/watched', 'Watched', watched)}</nav>${body}</div>`;
}

function comingUp(list) {
  if (!list.length) return '<p class="none" data-flip="o-none">No plans yet. Open a showing and tap Invite friends to start one.</p>';
  return `<div class="plans">${list.sort((a, b) => a.startMs - b.startMs).map((s) => {
    const local = new Date(s.startMs + 7 * 3600000); // Phnom Penh time
    return `<a class="plan" data-flip="o:${esc(s.id)}" data-show href="/i/${esc(s.id)}">${thumb(s)}<div><h2>${esc(s.title)}</h2>
      <p class="at">${dayName(local.toISOString().slice(0, 10))}, ${clock(local.getUTCHours() * 60 + local.getUTCMinutes())}</p><p class="muted">${esc(s.cinema)}</p>
      ${s.people.length ? `<ul class="names">${s.people.map(nameTag).join('')}</ul>` : '<p class="muted">Nobody has said yes yet</p>'}</div></a>`;
  }).join('')}</div>`;
}

function watchedList(list) {
  const people = new Map();
  for (const s of list) for (const p of s.people) {
    if (!people.has(p.id)) people.set(p.id, { ...p, movies: new Map() });
    people.get(p.id).movies.set(s.movie, s); // seeing a movie twice still counts as one
  }
  if (!people.size) return '<p class="none" data-flip="w-none">Nothing here yet. Movies you say yes to show up once they start.</p>';
  return [...people.values()].sort((a, b) => b.movies.size - a.movies.size || a.name.localeCompare(b.name)).map((p) => `<section class="fan" data-flip="w:${p.id}">
    <h2>${esc(p.name)}<span>${p.movies.size} ${p.movies.size === 1 ? 'movie' : 'movies'}</span></h2>
    <ul>${[...p.movies.values()].map((s) => `<li>${thumb(s)}<span>${esc(s.title)}</span></li>`).join('')}</ul></section>`).join('');
}

function go(path) {
  if (!routeId() && !isOurs()) listScroll = scrollY;
  history.pushState(null, '', path);
  show();
}
/** Redraw for the current address, putting the list back where it was left. */
function show() {
  if (!data) return;
  if (isOurs()) loadOurs();
  glide($('#app'), () => { render(); scrollTo({ top: routeId() || isOurs() ? 0 : listScroll, behavior: 'instant' }); });
}

async function share(button) {
  const label = button.textContent;
  const url = `${location.origin}/${button.id === 'invite' || isInvite() ? 'i' : 's'}/${routeId()}`;
  // Phones open their own share sheet. Computers copy the link instead.
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ url }); } catch { /* closed without sharing */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'Link copied';
    setTimeout(() => { button.textContent = label; }, 2000);
  } catch { prompt('Copy this link', url); }
}

function renderList() {
  document.title = 'Wensday cinema';
  const upcoming = data.showtimes.filter((s) => s.startMs > Date.now());
  const allowed = upcoming.filter((s) => !isSkipped(s));
  const days = [...new Set(allowed.map((s) => s.day))].sort();
  if (!days.includes(view.day)) [view.day] = days;
  const today = allowed.filter((s) => s.day === view.day);
  const movies = groupBy(today, (s) => s.movie).sort((a, b) => b[1].length - a[1].length).map(([m]) => m);
  const movie = movies.find((m) => m.id === view.movie) ?? movies[0];
  const shows = today.filter((s) => s.movie === movie
    && (view.place === 'all' || (view.place === 'mine' ? prefs.mine.includes(s.cinema.id) : s.cinema.id === view.place))
    && (!view.format || s.format === view.format) && TIMES[view.time][1](s.min) && !(prefs.hidePremium && isPremium(s)));
  const rows = groupBy(shows, (s) => s.cinema).sort(([a], [b]) => byPriority(a, b));
  const cinemas = [...data.cinemas].sort(byPriority);
  const broken = data.sources.filter((s) => !s.ok).map((s) => s.name);
  const age = Math.max(0, Math.round((Date.now() - data.checkedAt) / 60000));

  const scroll = { rail: $('.rail')?.scrollLeft ?? 0, days: $('.days')?.scrollLeft ?? 0 };
  const focused = document.activeElement?.id;
  $('#app').innerHTML = `${GRADIENT}
  <header>${movie?.poster ? `<img class="backdrop${backdropOf === movie.id ? '' : ' new'}" src="${https(movie.poster)}" alt="">` : ''}<div class="wrap"><h1>${LOGO}</h1><a class="btn" id="to-ours" href="/ours" data-show>Our movies</a><div class="days">${days.map((d) => `<button id="day-${d}" data-day="${d}" aria-pressed="${d === view.day}">${d === view.day ? '<i class="pill" data-flip="pill"></i>' : ''}<span>${dayName(d)}</span></button>`).join('')}</div></div></header>
  <div class="wrap">
    <div class="rail">${movies.map((m) => `<button id="movie-${esc(m.id)}" data-flip="m:${esc(m.id)}" data-movie="${esc(m.id)}" aria-pressed="${m === movie}"><div class="art" data-flip="art:${esc(m.id)}">${m.poster ? `<img src="${https(m.poster)}" alt="">` : '<div class="blank"></div>'}${m === movie ? '<i class="ring" data-flip="ring"></i>' : ''}</div><span>${esc(m.title)}</span></button>`).join('')}</div>
    <div class="pick"><div>${movie ? `<h2 data-flip="title:${esc(movie.id)}">${esc(movie.title)}</h2><p class="muted" data-flip="about:${esc(movie.id)}">${about(movie)}</p>` : ''}</div>
      <div class="filters">
        <select id="f-place" data-filter="place" aria-label="Cinema">${option('mine', `My cinemas (${prefs.mine.length})`, view.place)}${option('all', 'All cinemas', view.place)}${cinemas.map((c) => option(c.id, fullName(c), view.place)).join('')}</select>
        <select id="f-time" data-filter="time" aria-label="Time">${Object.entries(TIMES).map(([k, [label]]) => option(k, label, view.time)).join('')}</select>
        <select id="f-format" data-filter="format" aria-label="Format">${option('', 'Any format', view.format)}${['2D', '3D', 'IMAX', 'ScreenX', '4DX'].map((f) => option(f, f, view.format)).join('')}</select>
        <button id="premium" data-do="premium" aria-pressed="${prefs.hidePremium}">Hide premium</button>
        <button id="open-settings" data-do="settings">Settings</button>
      </div></div>
    ${rows.map(([c, list]) => `<div class="row" data-flip="r:${c.id}"><h3>${badge(c.chain)}<span>${esc(fullName(c))}${list.some((s) => s.backup) ? '<small>Times may be off</small>' : ''}</span></h3><div class="times">${(prefs.ideal.on ? [...list].sort((a, b) => rank(a) - rank(b) || a.startMs - b.startMs) : list).map(card).join('')}</div></div>`).join('')
      || (movie ? `<div class="none" data-flip="none">No showings match these filters.${view.place !== 'all' ? '<button data-do="all">Show all cinemas</button>' : ''}</div>`
        : `<div class="none">${upcoming.length ? 'Every movie is skipped by your settings.' : 'No upcoming showings found right now.'}</div>`)}
    <footer>Updated ${age < 1 ? 'just now' : age < 60 ? `${age} min ago` : `${Math.round(age / 60)} h ago`}.${broken.length ? ` Couldn’t reach ${esc(broken.join(' or '))}, so those times may be missing or out of date.` : ''}</footer>
  </div>`;
  backdropOf = movie?.id;
  $('.rail').scrollLeft = scroll.rail;
  $('.days').scrollLeft = scroll.days;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

// ---------- Settings panel ----------
const arrows = (kind, id, i, n, name) => `<span class="mv">${[[-1, '▲', 'up', i === 0], [1, '▼', 'down', i === n - 1]].map(([step, sign, word, off]) => `<button type="button" id="mv-${kind}-${id}-${word}" data-move="${kind}" data-id="${id}" data-step="${step}" aria-label="Move ${esc(name)} ${word}"${off ? ' disabled' : ''}>${sign}</button>`).join('')}</span>`;
const check = (id, on, label) => `<label><input type="checkbox" id="${esc(id)}"${on ? ' checked' : ''}>${esc(label)}</label>`;
const timeRow = (key, label, from, to) => `<div class="line"><label for="i-${key}">${label}</label><select id="i-${key}">${Array.from({ length: (to - from) / 30 + 1 }, (_, i) => from + i * 30).map((t) => option(t, clock(t), prefs.ideal[key])).join('')}</select></div>`;

const drawSettings = () => glide($('#settings'), renderSettings);

function renderSettings() {
  const top = $('.body')?.scrollTop ?? 0;
  const focused = document.activeElement?.id;
  const sorted = [...data.cinemas].sort(byPriority);
  const brands = groupBy(sorted, (c) => c.chain);
  const countries = [...new Set([...data.movies.map((m) => m.country), ...prefs.skipCountries, 'Cambodia'])].filter(Boolean).sort();
  $('#settings').innerHTML = `<form method="dialog"><div class="body"><h2 id="settings-title">Settings</h2>
    <section><h3>Our perfect time</h3>${check('i-on', prefs.ideal.on, 'Star showings that fit')}
      ${timeRow('from', 'Starts from', 420, 1380)}${timeRow('to', 'Starts no later than', 420, 1380)}${timeRow('end', 'Ends around', 540, 1620)}
      <p class="muted">Ending up to ${LEEWAY} minutes later is still fine.</p>
      <div class="wraps">${[['2D', '2D'], ['3D', '3D'], ['premium', 'Premium (VIP, Gold, ScreenX…)']].map(([v, l]) => check(`type-${v}`, prefs.ideal.types.includes(v), l)).join('')}</div></section>
    <section><h3>Movies to skip</h3><p class="muted">Skip movies made in</p>
      <div class="wraps">${countries.map((c) => check(`country-${c}`, prefs.skipCountries.includes(c), c)).join('')}</div>
      ${check('skip-dubs', prefs.skipDubs, 'Skip foreign movies dubbed in Khmer')}</section>
    <section><h3>Cinema priority</h3><p class="muted">Move brands, then the branches inside each one. Tick the ones that count as “My cinemas”.</p>
      ${brands.map(([chain, list], i) => `<div class="brand" data-flip="b:${esc(chain)}"><div class="line"><h4>${badge(chain)}${esc(chain)}</h4>${arrows('brand', chain, i, brands.length, chain)}</div>
        ${list.map((c, j) => `<div class="line branch" data-flip="c:${c.id}">${check(`mine-${c.id}`, prefs.mine.includes(c.id), c.short)}${list.length > 1 ? arrows('branch', c.id, j, list.length, fullName(c)) : ''}</div>`).join('')}</div>`).join('')}</section>
    </div><div class="done"><button>Done</button></div></form>`;
  $('.body').scrollTop = top;
  if (focused) {
    const el = document.getElementById(focused);
    // At the end of the list the pressed arrow switches off, so hand focus to the other one.
    (el?.disabled ? el.parentElement.querySelector('button:not(:disabled)') : el)?.focus({ preventScroll: true });
  }
}

function move(kind, id, step) {
  const sorted = [...data.cinemas].sort(byPriority);
  const list = kind === 'brand' ? [...new Set(sorted.map((c) => c.chain))] : sorted.filter((c) => c.chain === sorted.find((x) => x.id === id).chain).map((c) => c.id);
  const i = list.indexOf(id);
  if (i + step < 0 || i + step >= list.length) return;
  [list[i], list[i + step]] = [list[i + step], list[i]];
  const key = kind === 'brand' ? 'brands' : 'branches';
  prefs[key] = [...list, ...prefs[key].filter((x) => !list.includes(x))];
}

const toggle = (list, x, on) => (on ? [...new Set([...list, x])] : list.filter((y) => y !== x));

function changeSetting({ id, checked, value }) {
  const w = prefs.ideal;
  if (id === 'i-on') w.on = checked;
  else if (id === 'skip-dubs') prefs.skipDubs = checked;
  else if (id.startsWith('type-')) w.types = toggle(w.types, id.slice(5), checked);
  else if (id.startsWith('country-')) prefs.skipCountries = toggle(prefs.skipCountries, id.slice(8), checked);
  else if (id.startsWith('mine-')) prefs.mine = toggle(prefs.mine, id.slice(5), checked);
  else if (id.startsWith('i-')) {
    w[id.slice(2)] = +value;
    if (w.to < w.from) { if (id === 'i-from') w.to = w.from; else w.from = w.to; }
  }
  save();
  drawSettings();
}

// ---------- Events ----------
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-show]');
  if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); return go(link.getAttribute('href')); }
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.move) { move(d.move, d.id, +d.step); save(); return drawSettings(); }
  if (d.do === 'settings') { renderSettings(); $('.body').scrollTop = 0; return $('#settings').showModal(); }
  if (d.do === 'share') return share(b);
  if (d.do === 'invite') {
    // Move to the invite page too, so whoever invites can say yes themselves.
    // Put it under "Coming up" for everyone, even before the first yes.
    fetch(`/api/going/${routeId()}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"invite":true}' }).catch(() => {});
    if (!location.pathname.startsWith('/i/')) { history.replaceState(null, '', `/i/${routeId()}`); updateGuests(); }
    return share(b);
  }
  if (d.do === 'yes') { guests.asking = true; updateGuests(); return $('#g-name').focus(); }
  if (d.do === 'no') return answer('DELETE', myName);
  if (d.do === 'back') return go('/');
  if (d.do === 'other') { view.movie = d.id; view.place = 'all'; return go('/'); }
  if (d.day) view.day = d.day;
  else if (d.movie) view.movie = d.movie;
  else if (d.do === 'premium') { prefs.hidePremium = !prefs.hidePremium; save(); }
  else if (d.do === 'all') view.place = 'all';
  else return;
  draw();
  if (d.movie || d.day) centre(d.movie ? '.rail' : '.days');
});

/** Bring the chosen poster or day towards the middle of its strip. */
function centre(strip) {
  const box = $(strip);
  const on = box.querySelector('[aria-pressed=true]');
  if (on) box.scrollTo({ left: on.offsetLeft - box.offsetLeft - (box.clientWidth - on.clientWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
}
document.addEventListener('change', (e) => {
  if (e.target.closest('#settings')) changeSetting(e.target);
  else if (e.target.dataset.filter) { view[e.target.dataset.filter] = e.target.value; draw(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'g-form') return;
  e.preventDefault();
  const name = $('#g-name').value;
  if (name.trim()) answer('POST', name);
});
$('#settings').addEventListener('close', draw);
addEventListener('popstate', show);

async function load() {
  try {
    const res = await fetch('/api/listings');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = await res.json();
    const movies = new Map(next.movies.map((m) => [m.id, m]));
    const cinemas = new Map(next.cinemas.map((c) => [c.id, c]));
    next.showtimes = next.showtimes.map((s) => {
      const startMs = Date.parse(s.start);
      return { ...s, movie: movies.get(s.movie), cinema: cinemas.get(s.cinema), startMs, min: (startMs - Date.parse(`${s.day}T00:00:00+07:00`)) / 60000 };
    });
    if (!data && isOurs()) loadOurs();
    data = next;
    loadedAt = Date.now();
    if (!$('#settings').open && !guests.asking) draw();
  } catch (err) {
    console.error(err);
    if (!data) $('#app').innerHTML = '<p class="wrap loading">Couldn’t load movie times. Check your connection and refresh the page.</p>';
  }
}
load();
// Coming back to the tab later should not show old times.
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - loadedAt > 10 * 60_000) load(); });
