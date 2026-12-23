import type { Entry, RankResult, SourceDelta, SourceKey } from '../lib/core.ts';
import { ORD, pct, pts } from '../lib/core.ts';
import type { UiState } from '../lib/state.ts';
import { esc, fmtScore, tone, usd, VENDOR_COLOR, VENDOR_LABEL } from '../lib/ui.ts';

const RANK_NAME = { both: 'both sources', aa: 'Artificial Analysis', cb: 'CursorBench' } as const;

export function podiumSub(r: RankResult, s: UiState): string {
  const n = r.ranked.length;
  const eff = r.effectiveRank;
  const by = eff && eff !== s.rankBy ? `${RANK_NAME[s.rankBy]} → ${RANK_NAME[eff]}` : RANK_NAME[s.rankBy];
  const note = r.notice ? `<span class="notice">ⓘ ${esc(r.notice)}</span>` : '';
  return `For <b>${esc(r.baseline.name)}</b>, ranked by ${by} · ${n} ${n === 1 ? 'model qualifies' : 'models qualify'}${note}`;
}

export function podiumHtml(r: RankResult): string {
  return [0, 1, 2].map((i) => (r.ranked[i] ? card(r.ranked[i], i) : empty(i, r))).join('');
}

export function bestLineHtml(r: RankResult, s: UiState): string {
  if (s.scope !== 'AO') return '';
  return (['A', 'O'] as const)
    .map((v) => {
      const p = r.best[v];
      const dot = `<span class="dot" style="background:${VENDOR_COLOR[v]}"></span>`;
      const text = p ? `Best ${VENDOR_LABEL[v]}: <b>#${p.rank}</b> ${esc(p.entry.model.name)}` : `No ${VENDOR_LABEL[v]} model qualifies`;
      return `<span class="best">${dot}${text}</span>`;
    })
    .join('');
}

const place = (i: number) => `<span class="place${i === 0 ? ' place-1' : ''}">${ORD[i]}</span>`;

function empty(i: number, r: RankResult): string {
  const d = i === 0 ? r.diagnosis : null;
  const fix = d && d.fix ? `<button class="fix" data-fix="${esc(JSON.stringify(d.fix))}">${esc(d.fixLabel ?? 'Apply')}</button>` : '';
  return `<article class="card card-empty${i === 0 ? ' card-1' : ''}">
    <div class="card-top">${place(i)}</div>
    <span class="card-name muted">${i === 0 ? 'Nothing beats your model within your limits' : 'No other model qualifies'}</span>
    ${i === 0 ? `<span class="muted-sm">${esc(d ? d.text : 'Try a higher cost cap, a lower minimum gain, or more vendors.')}</span>${fix}` : ''}
  </article>`;
}

function card(e: Entry, i: number): string {
  const m = e.model;
  return `<article class="card${i === 0 ? ' card-1' : ''}">
    <div class="card-top">
      ${place(i)}
      <span class="vendor"><span class="dot" style="background:${VENDOR_COLOR[m.vendor]}"></span>${VENDOR_LABEL[m.vendor]}</span>
      <span class="card-value" title="Value score"><span class="card-value-n">${e.value.toFixed(1)}</span><span class="card-value-l">value score</span></span>
    </div>
    <h3 class="card-name">${esc(m.name)}</h3>
    <div class="mix">
      <span class="${tone(e.capability)}">capability ${pct(e.capability)}</span>
      <span class="mix-sep">·</span>
      <span class="${tone(e.saving)}">cost ${pct(-e.saving)}</span>
    </div>
    <div class="stats">
      ${stat('aa', 'Intelligence Index', e.deltas.aa, 'score')}
      ${stat('aa', 'AA cost / task', e.deltas.aa, 'cost')}
      ${stat('cb', 'CursorBench', e.deltas.cb, 'score', true)}
      ${stat('cb', 'Cursor cost / task', e.deltas.cb, 'cost')}
    </div>
  </article>`;
}

function stat(k: SourceKey, label: string, d: SourceDelta | null, kind: 'score' | 'cost', sep = false): string {
  const cls = `stat${sep ? ' stat-sep' : ''}`;
  if (!d) return `<div class="${cls}"><span class="stat-l">${label}</span><span class="stat-d muted">—</span><span class="stat-v">no data</span></div>`;
  if (kind === 'score')
    return `<div class="${cls}"><span class="stat-l">${label}</span><span class="stat-d ${tone(d.pts)}">${pts(d.pts)}</span><span class="stat-v">${fmtScore(k, d.from)} → ${fmtScore(k, d.to)}</span></div>`;
  return `<div class="${cls}"><span class="stat-l">${label}</span><span class="stat-d ${tone(-d.costPct)}">${pct(d.costPct)}</span><span class="stat-v">${usd(d.costFrom)} → ${usd(d.costTo)}</span></div>`;
}
