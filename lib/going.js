// The guest list: who said yes to which showing. Stored in Neon (Postgres).
import { neon } from '@neondatabase/serverless';

const MAX_GUESTS = 100;
const SHOW_ID = /^[a-z0-9-]{1,120}\/[a-z0-9-]{1,80}\/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)-[a-z0-9-]{1,80}$/;

/** "  dara   sok " -> { name: 'dara sok', key: 'dara sok' }. The key ignores capitals, so DARA is dara. */
export function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(name) || [...name].length > 30) return null;
  return { name, key: name.toLowerCase() };
}

/** When the showing in this link starts, or null if it is not a showing link. */
export function startOf(id) {
  const m = SHOW_ID.exec(id);
  const ms = m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+07:00`) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

/** What we keep about a showing, so our history still has its poster after it leaves the cinemas. */
export function snapshot(id, listings) {
  const s = listings?.showtimes.find((x) => x.id === id);
  const movie = s && listings.movies.find((m) => m.id === s.movie);
  const cinema = s && listings.cinemas.find((c) => c.id === s.cinema);
  return movie && cinema ? { id, movie: movie.id, title: movie.title, poster: movie.poster ?? null, cinema: cinema.name, start: s.start } : null;
}

export function guestList(sql) {
  let ready = null;
  const setUp = () => (ready ??= (async () => {
    await sql`create table if not exists members (id integer generated always as identity primary key, key text not null unique, name text not null, created_at timestamptz not null default now())`;
    await sql`create table if not exists showings (id text primary key, movie text not null, title text not null, poster text, cinema text not null, start_at timestamptz not null, created_at timestamptz not null default now())`;
    await sql`create table if not exists yeses (showing_id text not null references showings(id), member_id integer not null references members(id), created_at timestamptz not null default now(), primary key (showing_id, member_id))`;
  })().catch((err) => { ready = null; throw err; }));

  return {
    async list(id) {
      await setUp();
      return (await sql`select m.name from yeses y join members m on m.id = y.member_id where y.showing_id = ${id} order by y.created_at, m.id`).map((r) => r.name);
    },
    async knows(id) {
      await setUp();
      return (await sql`select 1 from showings where id = ${id}`).length > 0;
    },
    async addShowing(s) {
      await setUp();
      await sql`insert into showings (id, movie, title, poster, cinema, start_at) values (${s.id}, ${s.movie}, ${s.title}, ${s.poster}, ${s.cinema}, ${s.start}) on conflict (id) do nothing`;
    },
    /** A known name is reused as first written, whatever capitals are typed this time. */
    async join(id, { name, key }) {
      await setUp();
      await sql`insert into members (key, name) values (${key}, ${name}) on conflict (key) do nothing`;
      await sql`insert into yeses (showing_id, member_id) select ${id}, id from members where key = ${key} and (select count(*) from yeses where showing_id = ${id}) < ${MAX_GUESTS} on conflict do nothing`;
    },
    async leave(id, { key }) {
      await setUp();
      await sql`delete from yeses where showing_id = ${id} and member_id = (select id from members where key = ${key})`;
    },
    /** Every showing we invited each other to, newest first, with who said yes. */
    async history() {
      await setUp();
      const rows = await sql`
        select s.id, s.movie, s.title, s.poster, s.cinema, s.start_at,
          coalesce(json_agg(json_build_object('id', m.id, 'name', m.name) order by y.created_at, m.id) filter (where m.id is not null), '[]') as people
        from showings s left join yeses y on y.showing_id = s.id left join members m on m.id = y.member_id
        group by s.id order by s.start_at desc limit 1000`;
      return rows.map(({ start_at: at, ...s }) => ({ ...s, start: new Date(at).toISOString() }));
    },
  };
}

let shared = null;
const fromEnv = () => (process.env.DATABASE_URL ? (shared ??= guestList(neon(process.env.DATABASE_URL))) : null);

const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const NOT_SET_UP = 'The guest list isn’t set up yet';
const UNREACHABLE = 'Couldn’t reach the guest list. Try again in a moment.';

/**
 * GET = who is going, POST = I'm going (or { invite: true } to only start an invite), DELETE = I can't.
 * `listings` gives the current movie times, so only real showings can be added.
 */
export async function handleGoing(req, { listings, guests = fromEnv(), path = new URL(req.url).pathname }) {
  const id = path.replace(/^\/api\/going\//, '');
  const start = startOf(id);
  if (!start) return reply(404, { error: 'Unknown showing' });
  if (!guests) return reply(503, { error: NOT_SET_UP });
  try {
    if (req.method === 'POST' || req.method === 'DELETE') {
      if (!/^application\/json/.test(req.headers.get('content-type') ?? '')) return reply(415, { error: 'Send JSON' });
      const text = await req.text();
      let body = null;
      try { body = text.length < 1000 ? JSON.parse(text) : null; } catch { /* handled below */ }
      const person = cleanName(body?.name);
      const inviting = req.method === 'POST' && body?.invite === true;
      if (!person && !inviting) return reply(400, { error: 'Enter a name of up to 30 characters' });
      if (start < Date.now()) return reply(409, { error: 'This showing has already started' });
      if (req.method === 'DELETE') await guests.leave(id, person);
      else {
        if (!(await guests.knows(id))) {
          const details = snapshot(id, await listings());
          if (!details) return reply(404, { error: 'This showing isn’t listed any more' });
          await guests.addShowing(details);
        }
        if (person) await guests.join(id, person);
      }
    } else if (req.method !== 'GET') return reply(405, { error: 'Not allowed' });
    const [people, invited] = await Promise.all([guests.list(id), guests.knows(id)]);
    return reply(200, { people, invited });
  } catch (err) {
    console.error('[guest list]', err.message);
    return reply(502, { error: UNREACHABLE });
  }
}

/** Everything the "Our movies" page shows. */
export async function handleHistory(guests = fromEnv()) {
  if (!guests) return reply(503, { error: NOT_SET_UP });
  try {
    return reply(200, { showings: await guests.history() });
  } catch (err) {
    console.error('[our movies]', err.message);
    return reply(502, { error: UNREACHABLE });
  }
}
