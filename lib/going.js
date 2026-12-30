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

export function guestList(sql) {
  let ready = null;
  const setUp = () => (ready ??= (async () => {
    await sql`create table if not exists people (key text primary key, name text not null, created_at timestamptz not null default now())`;
    await sql`create table if not exists going (show_id text not null, person text not null references people(key), created_at timestamptz not null default now(), primary key (show_id, person))`;
  })().catch((err) => { ready = null; throw err; }));

  return {
    async list(id) {
      await setUp();
      return (await sql`select p.name from going g join people p on p.key = g.person where g.show_id = ${id} order by g.created_at, p.key`).map((r) => r.name);
    },
    /** A known name is reused as first written, whatever capitals are typed this time. */
    async join(id, { name, key }) {
      await setUp();
      await sql`insert into people (key, name) values (${key}, ${name}) on conflict (key) do nothing`;
      await sql`insert into going (show_id, person) select ${id}, ${key} where (select count(*) from going where show_id = ${id}) < ${MAX_GUESTS} on conflict do nothing`;
    },
    async leave(id, { key }) {
      await setUp();
      await sql`delete from going where show_id = ${id} and person = ${key}`;
    },
  };
}

let shared = null;
const fromEnv = () => (process.env.DATABASE_URL ? (shared ??= guestList(neon(process.env.DATABASE_URL))) : null);

/** GET = who is going, POST = I'm going, DELETE = I can't. Used by Vercel and the local server alike. */
export async function handleGoing(req, guests = fromEnv(), path = new URL(req.url).pathname) {
  const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
  const id = path.replace(/^\/api\/going\//, '');
  const start = startOf(id);
  if (!start) return reply(404, { error: 'Unknown showing' });
  if (!guests) return reply(503, { error: 'The guest list isn’t set up yet' });
  try {
    if (req.method === 'POST' || req.method === 'DELETE') {
      if (!/^application\/json/.test(req.headers.get('content-type') ?? '')) return reply(415, { error: 'Send JSON' });
      const body = await req.text();
      let person = null;
      try { person = body.length < 1000 ? cleanName(JSON.parse(body)?.name) : null; } catch { /* handled below */ }
      if (!person) return reply(400, { error: 'Enter a name of up to 30 characters' });
      if (start < Date.now()) return reply(409, { error: 'This showing has already started' });
      await (req.method === 'POST' ? guests.join(id, person) : guests.leave(id, person));
    } else if (req.method !== 'GET') return reply(405, { error: 'Not allowed' });
    return reply(200, { people: await guests.list(id) });
  } catch (err) {
    console.error('[guest list]', err.message);
    return reply(502, { error: 'Couldn’t reach the guest list. Try again in a moment.' });
  }
}
