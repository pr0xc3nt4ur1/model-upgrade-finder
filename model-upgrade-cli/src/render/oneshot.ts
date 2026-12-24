import { capLabel, fmtScore, pctW, RANK_LABEL, SCOPE_LABEL, usd } from '../core/format.ts';
import type { RankResult, SourceDelta } from '../core/rank.ts';
import { describeData, type Loaded } from '../data/store.ts';
import { VENDOR_NAME } from '../data/types.ts';
import { drawChart } from './chart.ts';
import { Screen, type ColorMode } from './screen.ts';
import type { Theme } from './theme.ts';
import { CARD_H, decimals, drawCards, drawTablePlain, drawVendorLine, tableHeight } from './views.ts';

/** Text report: header, top-3 cards, best per vendor, full ranking table (and optionally the chart). */
export function renderOneShot(r: RankResult, data: Loaded, t: Theme, mode: ColorMode, width: number, o: { showAll: boolean; chart?: 'aa' | 'cb' | 'blend' }): string {
  const W = Math.max(80, width);
  const cardsH = W >= 105 ? CARD_H : CARD_H * 3;
  const chartH = o.chart ? 22 : 0;
  const H = 5 + (r.notice ? 1 : 0) + cardsH + 2 + tableHeight(r, o.showAll) + (chartH ? chartH + 1 : 0);
  const dec = decimals(data.dataset.models);
  const s = new Screen(W, H);
  const b = r.baseline, op = r.options;
  let x = s.text(0, 0, 'model-upgrade', { fg: t.fg, bold: true });
  s.text(x + 2, 0, describeData(data), { fg: data.origin === 'sample' ? '#e0b15c' : t.muted }, W - x - 2);
  const stat = (k: 'aa' | 'cb', lab: string) => (b[k] ? `${lab} ${fmtScore(k, b[k]!.score)} at ${usd(b[k]!.cost)}/task` : `${lab} not tested`);
  x = s.text(0, 1, 'Replacing ', { fg: t.muted });
  x = s.text(x, 1, '● ', { fg: t.vendor[b.vendor] });
  x = s.text(x, 1, b.name, { fg: t.fg, bold: true });
  s.text(x, 1, `  (${VENDOR_NAME[b.vendor]} · ${stat('aa', 'Intelligence')} · ${stat('cb', 'CursorBench')})`, { fg: t.muted }, W - x);
  const capT = (k: 'aa' | 'cb', lab: string) => (r.caps[k] === null ? `${lab} n/a` : r.caps[k] === Infinity ? `${lab} no cap` : `${lab} ≤ ${usd(r.caps[k]!)}`);
  const weights = r.effectiveRank === 'both' ? ` · AA ${pctW(op.aaWeight)} / Cursor ${pctW(1 - op.aaWeight)}` : '';
  const by = r.effectiveRank && r.effectiveRank !== op.rankBy ? `${RANK_LABEL[op.rankBy]} → ${RANK_LABEL[r.effectiveRank]}` : RANK_LABEL[op.rankBy];
  s.text(0, 2, `Cost cap ${capLabel(op.cap)} (${r.effectiveRank === 'both' ? 'on blended cost' : `${capT('aa', 'AA')} · ${capT('cb', 'Cursor')}`})  ·  min gain ${op.minGain} pts  ·  rank by ${by}  ·  ${SCOPE_LABEL[op.scope]}`, { fg: t.muted }, W);
  s.text(0, 3, `Value = ${pctW(op.capabilityWeight)} capability gain + ${pctW(1 - op.capabilityWeight)} cost saving${weights}`, { fg: t.muted }, W);
  let y = 4;
  if (r.notice) { s.text(0, y, `ⓘ ${r.notice}`, { fg: t.accent, bold: true }, W); y++; }
  y++;
  y += drawCards(s, 0, y, Math.min(W, 160), r, t, { dec, selected: null });
  drawVendorLine(s, 1, y, Math.min(W, 160) - 2, r, t);
  y += 2;
  y += drawTablePlain(s, 0, y, W, r, t, o.showAll, dec);
  if (o.chart) drawChart(s, 0, y + 1, Math.min(W, 90), chartH, data.dataset.models, r, o.chart, null, t, false);
  return s.toLines(mode).join('\n').replace(/\n+$/, '') + '\n';
}

const d = (x: SourceDelta | null) => x && {
  from: x.from, to: x.to, pts: +x.pts.toFixed(2), costFrom: x.costFrom, costTo: x.costTo, costPct: +x.costPct.toFixed(2),
};

export function toJson(r: RankResult, data: Loaded) {
  const best = (p: RankResult['best']['A']) => (p ? { rank: p.rank, name: p.entry.model.name } : null);
  return {
    data: { origin: data.origin, sample: data.dataset.sample, fetchedAt: data.dataset.fetchedAt, sources: data.dataset.sources },
    baseline: r.baseline,
    options: r.options,
    caps: { aa: r.caps.aa === Infinity ? 'any' : r.caps.aa, cb: r.caps.cb === Infinity ? 'any' : r.caps.cb },
    rankBy: { requested: r.options.rankBy, effective: r.effectiveRank, fallbackReason: r.fallbackReason, notice: r.notice },
    diagnosis: r.diagnosis,
    best: { overall: best(r.best.overall), anthropic: best(r.best.A), openai: best(r.best.O) },
    ranked: r.ranked.map((e) => ({
      rank: e.rank, name: e.model.name, vendor: VENDOR_NAME[e.model.vendor],
      value: +e.value.toFixed(2), capabilityPct: +e.capability.toFixed(2), costSavingPct: +e.saving.toFixed(2),
      aa: d(e.deltas.aa), cb: d(e.deltas.cb),
    })),
    notQualifying: r.unranked.filter((u) => !u.isBaseline).map((u) => ({ name: u.model.name, code: u.code, source: u.source, reason: u.short })),
  };
}
