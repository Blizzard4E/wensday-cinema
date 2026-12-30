import { fetchLegend } from './sources/legend.js';
import { fetchPrime } from './sources/prime.js';
import { fetchMerl, isLegend } from './sources/merlmovie.js';
import { merge } from './merge.js';

/** Ask every source. One that fails keeps its last good answer from `previous`. */
export async function collect(previous = {}, pace) {
  const legend = fetchLegend(previous.legend?.partial ?? previous.legend?.data, pace).then((data) => ({ data }), (error) => ({ error }));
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
    }
  });
  if (sources.legend.error) {
    // Until every movie and day is answered, the stand-in supplies the times. Movie details are already good.
    const partial = results[0].reason?.partial;
    sources.legend = { ...sources.legend, partial, data: { movies: partial?.movies ?? [], showtimes: [] } };
  }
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
