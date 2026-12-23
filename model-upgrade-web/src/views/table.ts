import type { Entry, ModelRow, RankResult, SourceDelta, SourceKey, Unranked } from '../lib/core.ts';
import { ORD, pct, pts } from '../lib/core.ts';
import type { UiState } from '../lib/state.ts';
import { esc, fmtScore, reasonText, tone, usd, VENDOR_COLOR, VENDOR_LABEL } from '../lib/ui.ts';

export function tableSub(r: RankResult): string {
  const n = r.ranked.length;
  return `Same order as the top 3, continued · ${n} ${n === 1 ? 'model beats' : 'models beat'} yours within your limits`;
}

export const restCount = (r: RankResult) => r.unranked.filter((u) => !u.isBaseline).length;

export function tableBody(r: RankResult, s: UiState): string {
  const base = r.unranked.find((u) => u.isBaseline) ?? { model: r.baseline, isBaseline: true, reason: 'your current model', deltas: { aa: null, cb: null } };
  const rest = s.showAll ? r.unranked.filter((u) => !u.isBaseline) : [];
  const maxValue = Math.max(1, ...r.ranked.map((e) => e.value));
  // Your model sits where its own value (0) falls: after every model with a positive value.
  const above = r.ranked.filter((e) => e.value >= 0), below = r.ranked.filter((e) => e.value < 0);
  return [...above.map((e) => rankedRow(e, maxValue, s)), restRow(base), ...below.map((e) => rankedRow(e, maxValue, s)), ...rest.map(restRow)].join('');
}

function rankedRow(e: Entry, maxValue: number, s: UiState): string {
  const r = e.rank;
  const cls = r === 1 ? 'row-1' : r <= 3 ? 'row-top' : '';
  const rankCell = r <= 3 ? `<span class="place place-sm${r === 1 ? ' place-1' : ''}">${ORD[r - 1]}</span>` : `<span class="rank-n">#${r}</span>`;
  const barW = Math.max(4, (Math.max(0, e.value) / maxValue) * 100);
  const how = `${s.w}% × capability ${pct(e.capability)} + ${100 - s.w}% × saving ${pct(e.saving)} = ${e.value.toFixed(1)}`;
  return `<tr class="${cls}">
    <td>${rankCell}</td>
    <td>${modelCell(e.model, VENDOR_LABEL[e.model.vendor], r <= 3 ? 'strong' : '')}</td>
    ${scoreCell('aa', e.model, e.deltas.aa)}${costCell('aa', e.model, e.deltas.aa)}
    ${scoreCell('cb', e.model, e.deltas.cb)}${costCell('cb', e.model, e.deltas.cb)}
    <td>
      <div class="val" title="${esc(how)}">
        <div class="val-top"><span class="val-n">${e.value.toFixed(1)}</span><span class="val-bar" aria-hidden="true"><i style="width:${barW.toFixed(1)}%"></i></span></div>
        <dl class="val-parts">
          <dt>Capability</dt><dd class="${tone(e.capability)}">${pct(e.capability)}</dd>
          <dt>Cost</dt><dd class="${tone(e.saving)}">${pct(-e.saving)}</dd>
        </dl>
      </div>
    </td>
  </tr>`;
}

function restRow(u: Unranked): string {
  const m = u.model;
  const b = u.isBaseline;
  return `<tr class="${b ? 'row-base' : 'row-rest'}">
    <td>${b ? '<span class="you-tag">You</span>' : '<span class="rank-n muted">—</span>'}</td>
    <td>${modelCell(m, reasonText(u), b ? 'strong' : 'dim')}</td>
    ${scoreCell('aa', m, u.deltas.aa, b)}${costCell('aa', m, u.deltas.aa, b)}
    ${scoreCell('cb', m, u.deltas.cb, b)}${costCell('cb', m, u.deltas.cb, b)}
    ${cell(b ? 'baseline' : '—', b ? 'what you use now' : 'not ranked')}
  </tr>`;
}

function modelCell(m: ModelRow, sub: string, cls: string): string {
  return `<div class="cell"><span class="model-n ${cls}"><span class="dot" style="background:${VENDOR_COLOR[m.vendor]}"></span>${esc(m.name)}</span><span class="cell-sm">${esc(sub)}</span></div>`;
}

function cell(big: string, sm: string, t = 'muted'): string {
  return `<td><div class="cell"><span class="cell-big ${t}">${big}</span><span class="cell-sm">${sm}</span></div></td>`;
}

function scoreCell(k: SourceKey, m: ModelRow, d: SourceDelta | null, isBase = false): string {
  const r = m[k];
  if (!r) return cell('—', 'not tested');
  if (isBase) return cell('baseline', `yours: ${fmtScore(k, r.score)}`);
  if (!d) return cell('—', fmtScore(k, r.score));
  return cell(pts(d.pts), `${fmtScore(k, d.from)} → ${fmtScore(k, d.to)}`, tone(d.pts));
}

function costCell(k: SourceKey, m: ModelRow, d: SourceDelta | null, isBase = false): string {
  const r = m[k];
  if (!r) return cell('—', 'not tested');
  if (isBase) return cell('baseline', `yours: ${usd(r.cost)}`);
  if (!d) return cell('—', usd(r.cost));
  return cell(pct(d.costPct), `${usd(d.costFrom)} → ${usd(d.costTo)}`, tone(-d.costPct));
}
