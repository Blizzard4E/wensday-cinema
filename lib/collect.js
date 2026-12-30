import { fetchLegend } from './sources/legend.js';
import { fetchPrime } from './sources/prime.js';
import { fetchMerl, isLegend } from './sources/merlmovie.js';
import { merge } from './merge.js';

/** Ask every source. One that fails keeps its last good answer from `previous`. */
export async function collect(previous = {}) {
  const legend = fetchLegend().then((data) => ({ data }), (error) => ({ error }));
  const jobs = {
    legend: legend.then((r) => { if (r.error) throw r.error; return r.data; }),
    prime: fetchPrime(),
    // MerlMovie also lists Legend, so it stands in when Legend's own feed fails.
    merl: legend.then((r) => fetchMerl({ includeLegend: !!r.error })),
  };
  const names = Object.keys(jobs);
  const results = await Promise.allSettled(Object.values(jobs));
  const now = Date.now();
  const sources = { ...previous };
  results.forEach((r, i) => {
    const name = names[i];
    if (r.status === 'fulfilled') sources[name] = { at: now, error: null, data: r.value };
    else {
      console.error(`[${name}]`, r.reason?.message ?? r.reason);
      sources[name] = { at: null, data: null, ...sources[name], error: String(r.reason?.message ?? r.reason) };
      if (!sources[name].data && r.reason?.movies) sources[name].data = { movies: r.reason.movies, showtimes: [] };
    }
  });
  // The stand-in list replaces Legend's old times. Its movie details (country, rating) are still good.
  if (sources.legend.error && !sources.merl.error && sources.legend.data) sources.legend.data.showtimes = [];
  return { checkedAt: now, sources };
}

/** Turn what the sources gave us into the one list the page shows. */
export function toListings({ checkedAt, sources }) {
  const { legend, prime } = sources;
  let { merl } = sources;
  // Never list Legend twice when both sources have it.
  if (legend?.data?.showtimes.length && merl?.data) merl = { ...merl, data: { ...merl.data, showtimes: merl.data.showtimes.filter((s) => !isLegend(s.cinema)) } };
  const labels = { legend: 'Legend', prime: 'Prime', merl: 'Sabay (via MerlMovie)' };
  return {
    checkedAt,
    sources: Object.entries(sources).map(([id, s]) => ({ id, name: labels[id], ok: !s.error, at: s.at, ...(s.error && { reason: s.error.slice(0, 120) }) })),
    ...merge([legend, merl, prime].filter(Boolean)),
  };
}
