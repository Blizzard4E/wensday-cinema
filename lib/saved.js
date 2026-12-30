// Functions forget everything between runs, so the collected times are kept in Neon.
export function savedTimes(sql) {
  let ready = null;
  const setUp = () => (ready ??= sql`create table if not exists saved (key text primary key, value text not null, at timestamptz not null default now())`
    .catch((err) => { ready = null; throw err; }));
  return {
    async load() {
      await setUp();
      const [row] = await sql`select value from saved where key = 'times'`;
      return row ? JSON.parse(row.value) : null;
    },
    async save(times) {
      await setUp();
      const value = JSON.stringify(times);
      await sql`insert into saved (key, value) values ('times', ${value}) on conflict (key) do update set value = excluded.value, at = now()`;
    },
    /** True for one caller at a time, so visitors arriving together do not all ask the cinemas. */
    async claim() {
      await setUp();
      const rows = await sql`insert into saved (key, value) values ('refreshing', '') on conflict (key) do update set at = now() where saved.at < now() - interval '4 minutes' returning key`;
      return rows.length === 1;
    },
  };
}
