import { ALIASES } from './aliases.ts';
import { collectArtificialAnalysis } from './collectors/artificialAnalysis.ts';
import { collectCursorBench } from './collectors/cursorBench.ts';
import type { Collected } from './collectors/types.ts';
import { NameIndex, inferVendor, newModelName } from './normalize.ts';
import type { Dataset, SourceKey } from './types.ts';

export interface SourceReport {
  source: SourceKey;
  ok: boolean;
  error?: string;
  matched: number;
  /** Models (or efforts) this read found that were not in the catalog, now added to it. */
  added: string[];
  unmatched: { raw: string; why: string }[];
  notes: string[];
}

/** Merge collected readings into the catalog. A failed source keeps its previous values and date. */
export function merge(prev: Dataset, results: Partial<Record<SourceKey, Collected>>, aliases = ALIASES): { dataset: Dataset; reports: SourceReport[] } {
  const index = new NameIndex(prev.models.map((m) => m.name), aliases);
  const models = prev.models.map((m) => ({ ...m }));
  const byName = new Map(models.map((m) => [m.name, m]));
  const sources = { ...prev.sources };
  const reports: SourceReport[] = [];
  for (const k of ['aa', 'cb'] as SourceKey[]) {
    const c = results[k];
    if (!c) continue;
    const { matched, unmatched: missing } = index.matchAll(c.rows.map((r) => r.raw));
    const updated = new Set<string>();
    for (const r of c.rows) {
      const name = matched.get(r.raw);
      if (name) { Object.assign(byName.get(name)!, { [k]: { score: r.score, cost: r.cost } }, r.lab && { lab: r.lab }); updated.add(name); }
    }
    // Names the catalog does not know: add them as new models when they read cleanly as "model + effort".
    // Ambiguous names are never added (they might be a known model under another spelling).
    const added: string[] = [];
    const unmatched: { raw: string; why: string }[] = [];
    for (const u of missing) {
      const r = c.rows.find((x) => x.raw === u.raw)!;
      const name = u.why.startsWith('no catalog') ? newModelName(u.raw) : null;
      if (!name) { unmatched.push(u); continue; }
      const hit = index.lookup(name);
      if ('name' in hit) {
        // Another spelling of a model added earlier in this refresh: first reading wins.
        if (!updated.has(hit.name)) { Object.assign(byName.get(hit.name)!, { [k]: { score: r.score, cost: r.cost } }, r.lab && { lab: r.lab }); updated.add(hit.name); }
        continue;
      }
      if (byName.has(name)) { unmatched.push(u); continue; }
      const row = { name, vendor: inferVendor(name), aa: null, cb: null, [k]: { score: r.score, cost: r.cost }, ...(r.lab ? { lab: r.lab } : {}) };
      models.push(row);
      byName.set(name, row);
      index.add(name);
      added.push(name);
      updated.add(name);
    }
    // Sources often list only some efforts per model: keep earlier readings for the rest, and say so.
    const kept = models.filter((m) => m[k] && !updated.has(m.name)).length;
    const notes = kept ? [...c.notes, `${kept} catalog models not in this read kept their previous ${k.toUpperCase()} values`] : c.notes;
    sources[k] = { ...sources[k], url: c.url, fetchedAt: c.fetchedAt, ...(c.version ? { version: c.version } : {}) };
    reports.push({ source: k, ok: true, matched: updated.size - added.length, added, unmatched, notes });
  }
  const fetchedAt = [sources.aa.fetchedAt, sources.cb.fetchedAt].sort().at(-1)!;
  return { dataset: { schema: 1, fetchedAt, sample: false, sources, models }, reports };
}

export async function refresh(prev: Dataset, opts: { only?: SourceKey; apiKey?: string } = {}): Promise<{ dataset: Dataset; reports: SourceReport[]; changed: boolean }> {
  const results: Partial<Record<SourceKey, Collected>> = {};
  const failures: SourceReport[] = [];
  const jobs: [SourceKey, () => Promise<Collected>][] = [
    ['aa', () => collectArtificialAnalysis({ apiKey: opts.apiKey })],
    ['cb', () => collectCursorBench()],
  ];
  await Promise.all(jobs.filter(([k]) => !opts.only || opts.only === k).map(async ([k, run]) => {
    try {
      const c = await run();
      if (c.rows.length) results[k] = c;
      else failures.push({ source: k, ok: false, error: 'no rows parsed', matched: 0, added: [], unmatched: [], notes: c.notes });
    } catch (e) {
      const err = e as Error & { cause?: Error };
      failures.push({ source: k, ok: false, error: err.cause?.message ? `${err.message}: ${err.cause.message}` : err.message, matched: 0, added: [], unmatched: [], notes: [] });
    }
  }));
  const { dataset, reports } = merge(prev, results);
  return { dataset, reports: [...reports, ...failures].sort((a, b) => a.source.localeCompare(b.source)), changed: Object.keys(results).length > 0 };
}
