import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { collect, toListings } from './collect.js';

const FILE = new URL('../data/cache.json', import.meta.url);
const FRESH_FOR = 2 * 60 * 60_000;
const RETRY_AFTER = 15 * 60_000;

// What each source last gave us. A source that breaks keeps its last good answer.
let cache = { checkedAt: 0, sources: {} };
let running = null;

const loaded = readFile(FILE, 'utf8').then((s) => { cache = JSON.parse(s); }).catch(() => {});

async function refresh() {
  cache = await collect(cache.sources);
  await mkdir(new URL('.', FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(cache));
}

export async function getListings() {
  await loaded;
  const failing = Object.values(cache.sources).some((s) => s.error);
  const stale = Date.now() - cache.checkedAt > (failing ? RETRY_AFTER : FRESH_FOR);
  if (stale) running ??= refresh().catch((e) => console.error('refresh failed', e)).finally(() => { running = null; });
  // Wait only when there is nothing recent to show. Otherwise answer now and update behind the scenes.
  if (running && Date.now() - cache.checkedAt > 3 * 60 * 60_000) await running;
  return toListings(cache);
}
