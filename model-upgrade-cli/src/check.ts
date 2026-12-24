// `model-upgrade check`: the agent-facing report. For each saved role (or each model named), the best
// replacement from the SAME vendor and the best from Anthropic + OpenAI, under the same rules as the app.
// Output is a compact Markdown report (default, easy for an LLM to read and quote) or JSON (--json).
import { capLabel, pctW, RANK_LABEL } from './core/format.ts';
import { rank, type RankOptions, type RankResult, type Scope, type SourceDelta } from './core/rank.ts';
import { resolveModel } from './core/search.ts';
import { describeData, type Loaded } from './data/store.ts';
import { VENDOR_NAME, type ModelRow, type SourceKey } from './data/types.ts';

export interface CheckTarget { role: string | null; query: string }

export interface CheckPick {
  name: string;
  vendor: string;
  /** Position in that ranking (1 = best). */
  rank: number;
  /** Value score: capability gain % × weight + cost saving % × (1 − weight). Higher is better. */
  value: number;
  capabilityPct: number;
  costSavingPct: number;
  aa: Delta | null;
  cb: Delta | null;
}
interface Delta { from: number; to: number; pts: number; costFrom: number; costTo: number; costPct: number }

export interface CheckResult {
  role: string | null;
  query: string;
  current: { name: string; vendor: string; aa: ModelRow['aa']; cb: ModelRow['cb'] } | null;
  /** Best upgrade from the same vendor as the current model (null = none qualifies). */
  sameVendor: CheckPick | null;
  /** Best upgrade from the vendors in --vendors (default Anthropic + OpenAI). */
  anyVendor: CheckPick | null;
  /** Why there is no same-vendor upgrade (or why the model was not found). */
  note: string | null;
  /** Shown when ranking fell back to one source (e.g. the model has no CursorBench result). */
  notice: string | null;
}

export interface CheckReport {
  generatedAt: string;
  data: { description: string; origin: string; sample: boolean; fetchedAt: string; ageDays: number | null; stale: boolean };
  rules: RankOptions & { valueFormula: string };
  refresh: string | null;
  results: CheckResult[];
  /** Roles/models with a same-vendor upgrade. */
  upgradesFound: number;
}

const STALE_DAYS = 14;
const r2 = (x: number) => +x.toFixed(2);
const delta = (x: SourceDelta | null): Delta | null => x && { from: x.from, to: x.to, pts: r2(x.pts), costFrom: x.costFrom, costTo: x.costTo, costPct: r2(x.costPct) };

function pick(r: RankResult): CheckPick | null {
  const e = r.ranked[0];
  if (!e) return null;
  return {
    name: e.model.name, vendor: VENDOR_NAME[e.model.vendor], rank: e.rank, value: r2(e.value),
    capabilityPct: r2(e.capability), costSavingPct: r2(e.saving), aa: delta(e.deltas.aa), cb: delta(e.deltas.cb),
  };
}

export function runCheck(data: Loaded, targets: CheckTarget[], o: RankOptions, refreshNote: string | null = null, now = new Date()): CheckReport {
  const models = data.dataset.models;
  const results: CheckResult[] = targets.map(({ role, query }) => {
    const base = resolveModel(models, query);
    if (!base) return { role, query, current: null, sameVendor: null, anyVendor: null, note: `no model matches "${query}"`, notice: null };
    const current = { name: base.name, vendor: VENDOR_NAME[base.vendor], aa: base.aa, cb: base.cb };
    const any = rank(models, base, o);
    if (base.vendor === 'X') {
      return { role, query, current, sameVendor: null, anyVendor: pick(any), note: 'same-vendor check covers Anthropic and OpenAI only', notice: any.notice };
    }
    const same = rank(models, base, { ...o, scope: base.vendor as Scope });
    return {
      role, query, current, sameVendor: pick(same), anyVendor: pick(any),
      note: same.ranked.length ? null : (same.diagnosis?.text ?? 'no model qualifies'),
      notice: same.notice ?? any.notice,
    };
  });
  const ageDays = Number.isNaN(Date.parse(data.dataset.fetchedAt)) ? null : Math.floor((now.getTime() - Date.parse(data.dataset.fetchedAt)) / 86_400_000);
  return {
    generatedAt: now.toISOString(),
    data: {
      description: describeData(data, now), origin: data.origin, sample: !!data.dataset.sample || data.origin === 'sample',
      fetchedAt: data.dataset.fetchedAt, ageDays, stale: ageDays === null || ageDays > STALE_DAYS,
    },
    rules: { ...o, valueFormula: `value = ${pctW(o.capabilityWeight)} × capability gain % + ${pctW(1 - o.capabilityWeight)} × cost saving %` },
    refresh: refreshNote,
    results,
    upgradesFound: results.filter((r) => r.sameVendor).length,
  };
}

/* ── Markdown ── */

const sgn = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(d)}`;
const money = (x: number) => `$${x.toFixed(2)}`;
const scoreCell = (k: SourceKey, x: Delta | null) => (x ? `${sgn(x.pts)} pts (${x.from}${k === 'cb' ? '%' : ''} → ${x.to}${k === 'cb' ? '%' : ''})` : 'n/a');
// costPct is the change in cost: negative = cheaper
const costCell = (x: Delta | null) => (x ? `${sgn(x.costPct, 0)}% (${money(x.costFrom)} → ${money(x.costTo)})` : 'n/a');
const esc = (s: string) => s.replace(/\|/g, '\\|');

function table(rows: CheckResult[], which: 'sameVendor' | 'anyVendor'): string {
  const head = '| Role | Current model | Suggested model | Intelligence (AA) | AA cost/task | CursorBench | Cursor cost/task | Value |\n|---|---|---|---|---|---|---|---|';
  const lines = rows.map((r) => {
    const role = r.role ?? '(ad hoc)';
    const cur = r.current?.name ?? `not found: "${r.query}"`;
    const p = r[which];
    if (!p) {
      const why = which === 'sameVendor' ? (r.note ?? 'none qualifies') : 'none qualifies';
      return `| ${esc(role)} | ${esc(cur)} | **keep**: ${esc(why)} | | | | | |`;
    }
    return `| ${esc(role)} | ${esc(cur)} | **${esc(p.name)}** | ${scoreCell('aa', p.aa)} | ${costCell(p.aa)} | ${scoreCell('cb', p.cb)} | ${costCell(p.cb)} | ${p.value.toFixed(1)} |`;
  });
  return [head, ...lines].join('\n');
}

export function checkMarkdown(rep: CheckReport): string {
  const o = rep.rules;
  const out: string[] = [];
  out.push(`# model-upgrade check (${rep.generatedAt.slice(0, 10)})`, '');
  out.push(`Data: ${rep.data.description}`);
  if (rep.refresh) out.push(`Refresh: ${rep.refresh}`);
  if (rep.data.sample) out.push('WARNING: bundled SAMPLE data, not live benchmark figures. Run with --refresh.');
  else if (rep.data.stale) out.push(`WARNING: data is ${rep.data.ageDays ?? '?'} days old. Run with --refresh.`);
  out.push(`Rules: cost cap ${capLabel(o.cap)} per task${o.rankBy === 'both' ? ' on the blend of both benchmarks' : ''} · min gain ${o.minGain} pts · rank by ${RANK_LABEL[o.rankBy]} · ${o.valueFormula}`);
  out.push('Reading the table: pts = benchmark points gained (higher is better); cost % = change in cost per task (negative = cheaper).', '');
  out.push(`## Same vendor (recommended: ${rep.upgradesFound} of ${rep.results.length} can upgrade)`, '');
  out.push(table(rep.results, 'sameVendor'), '');
  out.push('## Any vendor (for reference)', '');
  out.push(table(rep.results, 'anyVendor'), '');
  const notices = rep.results.filter((r) => r.notice).map((r) => `- ${r.role ?? r.query}: ${r.notice}`);
  if (notices.length) out.push('Notes:', ...notices, '');
  const ups = rep.results.filter((r) => r.sameVendor);
  out.push('## Verdict', '');
  out.push(ups.length
    ? ups.map((r) => `- ${r.role ?? 'model'}: switch ${r.current!.name} → ${r.sameVendor!.name}`).join('\n')
    : '- No same-vendor upgrade under these rules. Keep the current models.');
  return out.join('\n') + '\n';
}
