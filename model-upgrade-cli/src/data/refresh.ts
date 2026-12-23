import { ALIASES } from './aliases.ts';
import { collectArtificialAnalysis } from './collectors/artificialAnalysis.ts';
import { collectCursorBench } from './collectors/cursorBench.ts';
import type { Collected } from './collectors/types.ts';
import { NameIndex } from './normalize.ts';
import type { Dataset, SourceKey } from './types.ts';

export interface SourceReport {
  source: SourceKey;
  ok: boolean;
  error?: string;
  matched: number;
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
    const { matched, unmatched } = index.matchAll(c.rows.map((r) => r.raw));
    const updated = new Set<string>();
    for (const r of c.rows) {
      const name = matched.get(r.raw);
      if (name) { byName.get(name)![k] = { score: r.score, cost: r.cost }; updated.add(name); }
    }
    // Sources often list only some efforts per model: keep earlier readings for the rest, and say so.
    const kept = models.filter((m) => m[k] && !updated.has(m.name)).length;
    const notes = kept ? [...c.notes, `${kept} catalog models not in this read kept their previous ${k.toUpperCase()} values`] : c.notes;
    sources[k] = { ...sources[k], url: c.url, fetchedAt: c.fetchedAt, ...(c.version ? { version: c.version } : {}) };
    reports.push({ source: k, ok: true, matched: updated.size, unmatched, notes });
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
      else failures.push({ source: k, ok: false, error: 'no rows parsed', matched: 0, unmatched: [], notes: c.notes });
    } catch (e) {
      const err = e as Error & { cause?: Error };
      failures.push({ source: k, ok: false, error: err.cause?.message ? `${err.message}: ${err.cause.message}` : err.message, matched: 0, unmatched: [], notes: [] });
    }
  }));
  const { dataset, reports } = merge(prev, results);
  return { dataset, reports: [...reports, ...failures].sort((a, b) => a.source.localeCompare(b.source)), changed: Object.keys(results).length > 0 };
}
