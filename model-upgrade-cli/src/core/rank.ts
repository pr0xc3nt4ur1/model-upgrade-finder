import type { ModelRow, SourceKey, Vendor } from '../data/types.ts';
import { SOURCE_NAME } from '../data/types.ts';

export type RankBy = 'both' | SourceKey;
export type Scope = 'AO' | 'A' | 'O' | 'AOX';
export type Cap = number | 'any';

export interface RankOptions {
  /** Max extra cost per task in %, relative to the baseline (0 = same or cheaper, -20 = at least 20% cheaper). */
  cap: Cap;
  /** Minimum score gain in points (ranking by both: the blended points). */
  minGain: number;
  rankBy: RankBy;
  scope: Scope;
  /** w: weight of capability gain vs cost saving in the value score (0..1). */
  capabilityWeight: number;
  /** ws: weight of Artificial Analysis vs CursorBench in "both" mode (0..1). */
  aaWeight: number;
}

export const DEFAULT_OPTIONS: RankOptions = { cap: 10, minGain: 0, rankBy: 'both', scope: 'AO', capabilityWeight: 0.7, aaWeight: 0.5 };

/** Candidate vs baseline on one source. */
export interface SourceDelta {
  from: number;
  to: number;
  /** Score change in points (to - from). */
  pts: number;
  /** Score change in % of the baseline score. */
  gainPct: number;
  costFrom: number;
  costTo: number;
  /** Cost change in % (negative = cheaper). */
  costPct: number;
  /** Cost saving in % (= -costPct; negative when it costs more). */
  savePct: number;
}

export interface Entry {
  model: ModelRow;
  rank: number;
  /** Value = w·G + (1−w)·S. */
  value: number;
  /** G: combined capability gain in %. */
  capability: number;
  /** S: combined cost saving in %. */
  saving: number;
  deltas: Record<SourceKey, SourceDelta | null>;
}

export type ReasonCode = 'baseline' | 'no-data' | 'base-no-data' | 'over-cap' | 'lower-score' | 'below-min';

export interface Unranked {
  model: ModelRow;
  isBaseline: boolean;
  /** Long reason, stable wording (the web app maps it to sentences). */
  reason: string;
  /** Machine-readable reason. */
  code: ReasonCode;
  /** Source the reason is about, if any. */
  source: SourceKey | null;
  /** Precise short text for a table column, e.g. "over cap (AA $0.30 > $0.29)". */
  short: string;
  deltas: Record<SourceKey, SourceDelta | null>;
}

/** Why rank-by differs from what was asked. */
export type FallbackReason = 'baseline-missing-aa' | 'baseline-missing-cb' | 'baseline-missing-both';

/** Explains an empty result and, when possible, offers a one-step fix. */
export interface Diagnosis {
  code: 'baseline-missing' | 'over-cap' | 'min-gain' | 'vendor-filter' | 'nothing-better';
  text: string;
  /** Options to apply to fix it (e.g. { cap: 40 }). */
  fix?: Partial<RankOptions>;
  /** Short label for the fix button, e.g. "Try +40%". */
  fixLabel?: string;
}

export interface BestPick {
  entry: Entry;
  rank: number;
}

export interface RankResult {
  baseline: ModelRow;
  options: RankOptions;
  /** USD cost cap per task for each source (Infinity = no cap, null = baseline has no data there). */
  caps: Record<SourceKey, number | null>;
  ranked: Entry[];
  best: { overall: BestPick | null; A: BestPick | null; O: BestPick | null };
  /** In-scope models that did not qualify (baseline first), with the reason. */
  unranked: Unranked[];
  /** Rank-by actually used (differs from options.rankBy after a fallback; null = baseline has no data at all). */
  effectiveRank: RankBy | null;
  fallbackReason: FallbackReason | null;
  /** One-line notice when rank-by fell back, e.g. "Your model isn't in CursorBench, so ranking uses Artificial Analysis only". */
  notice: string | null;
  /** Set when nothing qualifies: names the real blocker. */
  diagnosis: Diagnosis | null;
}

const EPS = 1e-9;

export const inScope = (scope: Scope, v: Vendor) => scope.includes(v);

export function sourcesFor(rankBy: RankBy): SourceKey[] {
  return rankBy === 'both' ? ['aa', 'cb'] : [rankBy];
}

export function costCap(base: ModelRow, k: SourceKey, cap: Cap): number | null {
  const b = base[k];
  if (!b) return null;
  return cap === 'any' ? Infinity : b.cost * (1 + cap / 100);
}

export function delta(m: ModelRow, base: ModelRow, k: SourceKey): SourceDelta | null {
  const c = m[k], b = base[k];
  if (!c || !b) return null;
  const costPct = (c.cost / b.cost - 1) * 100;
  return {
    from: b.score, to: c.score, pts: c.score - b.score, gainPct: ((c.score - b.score) / b.score) * 100,
    costFrom: b.cost, costTo: c.cost, costPct, savePct: -costPct,
  };
}

/** Hard filter for one source: both have data, within cost cap, strictly better, gain ≥ min gain. */
export function qualifies(m: ModelRow, base: ModelRow, k: SourceKey, o: RankOptions): boolean {
  if (m.name === base.name) return false;
  const c = m[k], b = base[k];
  if (!c || !b) return false;
  const lim = costCap(base, k, o.cap)!;
  return c.cost <= lim + EPS && c.score > b.score && c.score - b.score >= o.minGain;
}

/** Both benchmarks averaged with the source weight, against your model. Null unless both models have both. */
export function blend(m: ModelRow, base: ModelRow, aaWeight: number): { pts: number; gainPct: number; costPct: number } | null {
  const a = delta(m, base, 'aa'), c = delta(m, base, 'cb');
  if (!a || !c) return null;
  const mix = (x: number, y: number) => aaWeight * x + (1 - aaWeight) * y;
  return { pts: mix(a.pts, c.pts), gainPct: mix(a.gainPct, c.gainPct), costPct: mix(a.costPct, c.costPct) };
}

const capPct = (cap: Cap) => (cap === 'any' ? Infinity : cap);
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n))}%`;

/**
 * Hard filter for the chosen rank-by. One benchmark: that benchmark's cost and score. Both: the blend decides,
 * so a model that costs more on one benchmark still qualifies when the average cost is within the cap.
 */
export function passes(m: ModelRow, base: ModelRow, o: RankOptions): boolean {
  if (m.name === base.name) return false;
  if (o.rankBy !== 'both') return qualifies(m, base, o.rankBy, o);
  const b = blend(m, base, o.aaWeight);
  return !!b && b.costPct <= capPct(o.cap) + EPS && b.gainPct > EPS && b.pts >= o.minGain - EPS;
}

/** Over the cost cap, judged the same way the ranking judges it. `k` is the benchmark tab being drawn. */
export function overCap(m: ModelRow, r: RankResult, k: SourceKey): boolean {
  if (r.effectiveRank === 'both') {
    const b = blend(m, r.baseline, r.options.aaWeight);
    if (b) return b.costPct > capPct(r.options.cap) + EPS;
  }
  const lim = r.caps[k], c = m[k];
  return lim !== null && !!c && c.cost > lim + EPS;
}

/** What a chart can plot: one benchmark, or both blended with the Artificial Analysis vs CursorBench weight. */
export type ChartKey = SourceKey | 'blend';

/** The chart actually drawn: the blend needs your model on both benchmarks, otherwise show the one it has. */
export function shownChart(k: ChartKey, base: ModelRow): ChartKey {
  return k !== 'blend' || (base.aa && base.cb) ? k : base.cb ? 'cb' : 'aa';
}

/**
 * Where a model sits on a chart. On a benchmark: its score and cost per task.
 * On the blend, both relative to your model, with the same averages as the cards:
 * score = capability change in %, cost = multiple of your cost (1 = the same). Needs both benchmarks.
 */
export function chartPoint(m: ModelRow, k: ChartKey, base: ModelRow, aaWeight: number): { score: number; cost: number } | null {
  if (k !== 'blend') return m[k];
  const b = blend(m, base, aaWeight);
  return b && { score: b.gainPct, cost: 1 + b.costPct / 100 };
}

export function valueOf(m: ModelRow, base: ModelRow, o: RankOptions): { value: number; capability: number; saving: number } | null {
  if (!passes(m, base, o)) return null;
  let G: number, S: number;
  if (o.rankBy === 'both') {
    const b = blend(m, base, o.aaWeight)!;
    G = b.gainPct;
    S = -b.costPct;
  } else {
    const d = delta(m, base, o.rankBy)!;
    G = d.gainPct;
    S = d.savePct;
  }
  const w = o.capabilityWeight;
  return { value: w * G + (1 - w) * S, capability: G, saving: S };
}

const costOf = (m: ModelRow) => (m.aa ? m.aa.cost : m.cb ? m.cb.cost : Infinity);

const SHORT: Record<SourceKey, string> = { aa: 'AA', cb: 'Cursor' };
const money = (n: number) => `$${n.toFixed(2)}`;

interface Why { reason: string; code: ReasonCode; source: SourceKey | null; short: string }

/** Why a model does not qualify (first blocker wins), in long, short and coded form. */
export function explain(m: ModelRow, base: ModelRow, o: RankOptions): Why {
  if (m.name === base.name) return { reason: 'your current model', code: 'baseline', source: null, short: 'your model' };
  const ks = sourcesFor(o.rankBy);
  const tag = (k: SourceKey) => (ks.length > 1 ? ` (${SHORT[k]})` : '');
  for (const k of ks) {
    if (!base[k]) return { reason: `yours not in ${SOURCE_NAME[k]}`, code: 'base-no-data', source: k, short: `you: not in ${SHORT[k]}` };
    if (!m[k]) return { reason: `not in ${SOURCE_NAME[k]}`, code: 'no-data', source: k, short: `not in ${SHORT[k]}` };
  }
  if (o.rankBy === 'both') {
    const b = blend(m, base, o.aaWeight)!;
    if (b.costPct > capPct(o.cap) + EPS)
      return { reason: 'over cost cap (blend)', code: 'over-cap', source: null, short: `over cap (blend ${signed(b.costPct)} > ${signed(capPct(o.cap))})` };
    if (b.gainPct <= EPS) return { reason: 'not better (blend)', code: 'lower-score', source: null, short: 'lower score (blend)' };
    return { reason: 'gain below minimum', code: 'below-min', source: null, short: 'below min gain (blend)' };
  }
  for (const k of ks) {
    const lim = costCap(base, k, o.cap)!;
    if (m[k]!.cost > lim + EPS)
      return { reason: `over cost cap (${SHORT[k]})`, code: 'over-cap', source: k, short: `over cap (${SHORT[k]} ${money(m[k]!.cost)} > ${money(lim)})` };
  }
  for (const k of ks)
    if (m[k]!.score <= base[k]!.score) return { reason: `not better (${SHORT[k]})`, code: 'lower-score', source: k, short: `lower score${tag(k)}` };
  const k = ks.find((s) => m[s]!.score - base[s]!.score < o.minGain) ?? ks[0];
  return { reason: 'gain below minimum', code: 'below-min', source: k, short: `below min gain${tag(k)}` };
}

/** Long reason only (kept for compatibility). */
export function whyNot(m: ModelRow, base: ModelRow, o: RankOptions): string {
  return explain(m, base, o).reason;
}

/** Rank-by to use for this baseline: "both" falls back to the source(s) the baseline has. */
export function effectiveRankBy(base: ModelRow, rankBy: RankBy): { rankBy: RankBy | null; fallback: FallbackReason | null } {
  if (!base.aa && !base.cb) return { rankBy: null, fallback: 'baseline-missing-both' };
  if (rankBy !== 'both') return { rankBy, fallback: null };
  if (!base.cb) return { rankBy: 'aa', fallback: 'baseline-missing-cb' };
  if (!base.aa) return { rankBy: 'cb', fallback: 'baseline-missing-aa' };
  return { rankBy: 'both', fallback: null };
}

function noticeFor(f: FallbackReason | null): string | null {
  if (f === 'baseline-missing-cb') return "Your model isn't in CursorBench, so ranking uses Artificial Analysis only";
  if (f === 'baseline-missing-aa') return "Your model isn't in Artificial Analysis, so ranking uses CursorBench only";
  if (f === 'baseline-missing-both') return 'Your model has no score in Artificial Analysis or CursorBench, so nothing can be compared';
  return null;
}

function score(pool: ModelRow[], base: ModelRow, o: RankOptions): Entry[] {
  return pool
    .map((m) => ({ m, v: valueOf(m, base, o) }))
    .filter((x): x is { m: ModelRow; v: NonNullable<ReturnType<typeof valueOf>> } => x.v !== null)
    .sort((x, y) => y.v.value - x.v.value || costOf(x.m) - costOf(y.m))
    .map(({ m, v }, i) => ({ model: m, rank: i + 1, ...v, deltas: { aa: delta(m, base, 'aa'), cb: delta(m, base, 'cb') } }));
}

/** Nothing qualifies: find the real blocker, in priority order, with a one-step fix when there is one. */
function diagnose(models: ModelRow[], pool: ModelRow[], base: ModelRow, o: RankOptions, eff: RankBy | null): Diagnosis {
  if (eff === null) return { code: 'baseline-missing', text: noticeFor('baseline-missing-both')! + '.' };
  const ks = sourcesFor(eff);
  if (o.rankBy !== 'both' && !base[o.rankBy]) {
    const other: SourceKey = o.rankBy === 'aa' ? 'cb' : 'aa';
    return {
      code: 'baseline-missing', text: `Your model isn't in ${SOURCE_NAME[o.rankBy]}. Rank by ${SOURCE_NAME[other]} instead.`,
      fix: { rankBy: other }, fixLabel: `Rank by ${SHORT[other]}`,
    };
  }
  // Both: better on the blend but dearer on the blend than the cap.
  const dearer = eff !== 'both' ? [] : pool
    .filter((m) => m.name !== base.name)
    .map((m) => ({ m, b: blend(m, base, o.aaWeight) }))
    .filter((x): x is { m: ModelRow; b: NonNullable<ReturnType<typeof blend>> } => !!x.b && x.b.gainPct > EPS && x.b.pts >= o.minGain - EPS && x.b.costPct > capPct(o.cap) + EPS)
    .sort((x, y) => x.b.costPct - y.b.costPct);
  if (dearer.length) {
    const c = dearer[0], n = dearer.length;
    const z = Math.max(5, Math.ceil((c.b.costPct - 1e-6) / 5) * 5);
    return {
      code: 'over-cap',
      text: `${n} ${n === 1 ? 'model scores' : 'models score'} higher on the blend but ${n === 1 ? 'costs' : 'cost'} more than ${signed(capPct(o.cap))} on average (cheapest: ${c.m.name} at ${signed(c.b.costPct)}). Try +${z}%.`,
      fix: { cap: z }, fixLabel: `Try +${z}%`,
    };
  }
  // One benchmark: better, gain ≥ min, but over the cost cap.
  const over = (eff === 'both' ? ([] as ModelRow[]) : pool)
    .filter((m) => m.name !== base.name && ks.every((k) => m[k] && m[k]!.score > base[k]!.score && m[k]!.score - base[k]!.score >= o.minGain))
    .map((m) => {
      const need = Math.max(...ks.map((k) => (m[k]!.cost / base[k]!.cost - 1) * 100));
      const k = ks.reduce((a, b) => ((m[b]!.cost / base[b]!.cost) > (m[a]!.cost / base[a]!.cost) ? b : a));
      return { m, need, k };
    })
    .sort((a, b) => a.need - b.need);
  if (over.length) {
    const c = over[0];
    const lim = costCap(base, c.k, o.cap)!;
    const z = Math.max(5, Math.ceil((c.need - 1e-6) / 5) * 5);
    const n = over.length;
    return {
      code: 'over-cap',
      text: `${n} ${n === 1 ? 'model scores' : 'models score'} higher but ${n === 1 ? 'costs' : 'cost'} more than ${money(lim)}${ks.length > 1 ? ` on ${SHORT[c.k]}` : ''} (cheapest: ${c.m.name} at ${money(c.m[c.k]!.cost)}, +${Math.round(c.need)}%). Try +${z}%.`,
      fix: { cap: z }, fixLabel: `Try +${z}%`,
    };
  }
  if (o.minGain > 0) {
    const n = score(pool, base, { ...o, rankBy: eff, minGain: 0 }).length;
    if (n) return { code: 'min-gain', text: `${n} ${n === 1 ? 'model is' : 'models are'} better, but by less than +${o.minGain} pts. Set min gain to 0.`, fix: { minGain: 0 }, fixLabel: 'Min gain 0' };
  }
  if (o.scope !== 'AOX') {
    const hidden = score(models.filter((m) => !inScope(o.scope, m.vendor)), base, { ...o, rankBy: eff });
    if (hidden.length) {
      const k = hidden.length;
      return { code: 'vendor-filter', text: `The vendor filter hides ${k} qualifying ${k === 1 ? 'model' : 'models'} (best: ${hidden[0].model.name}). Show all vendors.`, fix: { scope: 'AOX' }, fixLabel: 'All vendors' };
    }
  }
  const on = eff === 'both' ? 'the blend of both benchmarks' : SOURCE_NAME[ks[0]];
  return { code: 'nothing-better', text: `No model scores higher than yours on ${on}.` };
}

export function rank(models: ModelRow[], baseline: ModelRow, options: Partial<RankOptions> = {}): RankResult {
  const o: RankOptions = { ...DEFAULT_OPTIONS, ...options };
  const { rankBy: eff, fallback } = effectiveRankBy(baseline, o.rankBy);
  const eo: RankOptions = { ...o, rankBy: eff ?? o.rankBy };
  const pool = models.filter((m) => inScope(o.scope, m.vendor));
  const ranked: Entry[] = eff === null ? [] : score(pool, baseline, eo);
  const pick = (f: (e: Entry) => boolean): BestPick | null => {
    const e = ranked.find(f);
    return e ? { entry: e, rank: e.rank } : null;
  };
  const rankedNames = new Set(ranked.map((e) => e.model.name));
  const unranked: Unranked[] = pool
    .filter((m) => !rankedNames.has(m.name))
    .map((m) => ({ model: m, isBaseline: m.name === baseline.name, ...explain(m, baseline, eo), deltas: { aa: delta(m, baseline, 'aa'), cb: delta(m, baseline, 'cb') } }))
    .sort((x, y) => (x.isBaseline ? -1 : y.isBaseline ? 1 : (y.model.aa?.score ?? 0) - (x.model.aa?.score ?? 0)));
  return {
    baseline, options: o,
    caps: { aa: costCap(baseline, 'aa', o.cap), cb: costCap(baseline, 'cb', o.cap) },
    ranked,
    best: { overall: pick(() => true), A: pick((e) => e.model.vendor === 'A'), O: pick((e) => e.model.vendor === 'O') },
    unranked,
    effectiveRank: eff,
    fallbackReason: fallback,
    notice: noticeFor(fallback),
    diagnosis: ranked.length ? null : diagnose(models, pool, baseline, o, eff),
  };
}
