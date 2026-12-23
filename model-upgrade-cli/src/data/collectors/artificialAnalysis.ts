import type { Collected, Fetch, RawReading } from './types.ts';
import { USER_AGENT } from './types.ts';

export const AA_PAGE = 'https://artificialanalysis.ai/models';
export const AA_API = 'https://artificialanalysis.ai/api/v2/data/llms/models';

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(+x) ? +x : null);

/** Looks up the first present field among several plausible names (the API schema is not pinned here). */
function pick(o: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!o) return null;
  for (const k of keys) {
    const v = num(o[k]);
    if (v !== null) return v;
  }
  return null;
}

const SCORE_KEYS = ['artificial_analysis_intelligence_index', 'intelligence_index', 'intelligenceIndex'];
const COST_KEYS = ['cost_per_task', 'cost_per_task_usd', 'costPerTask', 'intelligence_index_cost_per_task'];

/** Official API (needs AA_API_KEY). Rows without a cost-per-task figure are skipped and counted in notes. */
export function parseAAApi(json: unknown): { rows: RawReading[]; notes: string[] } {
  const data = (json as { data?: unknown[] })?.data;
  if (!Array.isArray(data)) return { rows: [], notes: ['AA API: response has no data[] array'] };
  const rows: RawReading[] = [];
  let noCost = 0;
  for (const item of data as Record<string, unknown>[]) {
    const name = typeof item.name === 'string' ? item.name : null;
    const ev = item.evaluations as Record<string, unknown> | undefined;
    const score = pick(ev, SCORE_KEYS) ?? pick(item, SCORE_KEYS);
    const cost = pick(item, COST_KEYS) ?? pick(ev, COST_KEYS) ?? pick(item.pricing as Record<string, unknown>, COST_KEYS);
    if (!name || score === null) continue;
    if (cost === null) { noCost++; continue; }
    rows.push({ raw: name, score, cost });
  }
  const notes = noCost ? [`AA API: ${noCost} models had a score but no cost-per-task field; skipped`] : [];
  return { rows, notes };
}

/** Public page (no key): best-effort scrape of JSON objects embedded in the Next.js payload. */
export function parseAAHtml(html: string): { rows: RawReading[]; notes: string[] } {
  const text = html.replace(/\\"/g, '"');
  const rows: RawReading[] = [];
  const seen = new Set<string>();
  const objRe = /\{[^{}]*"(?:artificial_analysis_intelligence_index|intelligence_index)"\s*:\s*[-\d.]+[^{}]*\}/g;
  for (const m of text.matchAll(objRe)) {
    let o: Record<string, unknown>;
    try { o = JSON.parse(m[0]); } catch { continue; }
    const name = typeof o.name === 'string' ? o.name : typeof o.short_name === 'string' ? o.short_name : null;
    const score = pick(o, SCORE_KEYS), cost = pick(o, COST_KEYS);
    if (!name || score === null || cost === null || seen.has(name)) continue;
    seen.add(name);
    rows.push({ raw: name, score, cost });
  }
  // Current site layout (Dec 2026): camelCase model objects with nested cost objects, e.g.
  //   "shortName":"GPT-6.3 Astra (max)", … "intelligenceIndex":61.4, … "intelligenceIndexCostPerTask":{"cost":{"total":8.06
  const costRe = /"intelligenceIndexCostPerTask":\{"cost":\{"total":([\d.]+)/g;
  for (const m of text.matchAll(costRe)) {
    const back = text.slice(Math.max(0, m.index! - 15000), m.index);
    const names = [...back.matchAll(/"shortName":"([^"]{2,80})"/g)];
    const nm = names.at(-1);
    if (!nm) continue;
    const after = back.slice(nm.index! + nm[0].length);
    const score = [...after.matchAll(/"intelligenceIndex":([\d.]+)/g)].at(-1);
    if (!score || seen.has(nm[1])) continue;
    seen.add(nm[1]);
    rows.push({ raw: nm[1], score: Math.round(parseFloat(score[1]) * 10) / 10, cost: Math.round(parseFloat(m[1]) * 100) / 100 });
  }
  return { rows, notes: rows.length ? [] : ['AA page: no embedded model data found (layout may have changed); set AA_API_KEY to use the API'] };
}

export async function collectArtificialAnalysis(opts: { fetch?: Fetch; apiKey?: string; timeoutMs?: number } = {}): Promise<Collected> {
  const f = opts.fetch ?? fetch;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
  const fetchedAt = new Date().toISOString();
  if (opts.apiKey) {
    const res = await f(AA_API, { headers: { 'x-api-key': opts.apiKey, 'user-agent': USER_AGENT, accept: 'application/json' }, signal });
    if (!res.ok) throw new Error(`AA API HTTP ${res.status}`);
    const { rows, notes } = parseAAApi(await res.json());
    return { source: 'aa', url: AA_API, fetchedAt, rows, notes };
  }
  const res = await f(AA_PAGE, { headers: { 'user-agent': USER_AGENT, accept: 'text/html' }, signal });
  if (!res.ok) throw new Error(`AA page HTTP ${res.status}`);
  const { rows, notes } = parseAAHtml(await res.text());
  return { source: 'aa', url: AA_PAGE, fetchedAt, rows, notes };
}
