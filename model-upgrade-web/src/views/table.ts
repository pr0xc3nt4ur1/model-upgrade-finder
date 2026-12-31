import type { Entry, ModelRow, RankResult, SourceDelta, SourceKey, Unranked } from '../lib/core.ts';
import { ORD, pct, pts } from '../lib/core.ts';
import type { UiState } from '../lib/state.ts';
import { labColor, labOf, matches, terms } from '../lib/labs.ts';
import { esc, fmtScore, reasonText, tone, usd, VENDOR_COLOR, VENDOR_LABEL } from '../lib/ui.ts';

export function tableSub(r: RankResult): string {
  const n = r.ranked.length;
  return `Same order as the top 3, continued · ${n} ${n === 1 ? 'model beats' : 'models beat'} yours within your limits`;
}

export const restCount = (r: RankResult) => r.unranked.filter((u) => !u.isBaseline).length;

/** Value score for a model outside the limits, from the sources the ranking uses (or the only one it has). */
function scoreOf(u: Unranked, r: RankResult, s: UiState): { value: number; partial: string } | null {
  const { aa, cb } = u.deltas;
  const k = r.effectiveRank;
  const value = (g: number, save: number) => (s.w / 100) * g + (1 - s.w / 100) * save;
  if (k === 'aa' || k === 'cb') return u.deltas[k] ? { value: value(u.deltas[k]!.gainPct, u.deltas[k]!.savePct), partial: '' } : null;
  const ws = s.ws / 100;
  if (aa && cb) return { value: value(ws * aa.gainPct + (1 - ws) * cb.gainPct, ws * aa.savePct + (1 - ws) * cb.savePct), partial: '' };
  const one = aa ?? cb;
  return one ? { value: value(one.gainPct, one.savePct), partial: aa ? 'AA only' : 'Cursor only' } : null;
}

export function tableBody(r: RankResult, s: UiState, filter = '', onCount: (label: string) => void = () => {}): string {
  const t = terms(filter);
  const keep = (m: ModelRow) => matches(m.name, t);
  const base = r.unranked.find((u) => u.isBaseline) ?? { model: r.baseline, isBaseline: true, reason: 'your current model', deltas: { aa: null, cb: null } };
  const maxValue = Math.max(1, ...r.ranked.map((e) => e.value));
  const ranked = r.ranked.filter((e) => keep(e.model));
  const rows = s.showAll ? r.unranked.filter((u) => !u.isBaseline).map((u) => ({ u, sc: scoreOf(u as Unranked, r, s) })) : [];
  const byValue = (a: (typeof rows)[number], b: (typeof rows)[number]) => (b.sc?.value ?? -1e12) - (a.sc?.value ?? -1e12);
  const placed = rows.filter((x) => x.sc && !x.sc.partial).sort(byValue).map((x, i) => ({ ...x, pos: r.ranked.length + i + 1 }));
  const partial = rows.filter((x) => !x.sc || x.sc.partial).sort(byValue).map((x) => ({ ...x, pos: 0 }));
  const group = (text: string) => `<tr class="group"><td colspan="7">${text}</td></tr>`;
  const list = (title: string, xs: typeof placed) => {
    const f = xs.filter((x) => keep(x.u.model));
    return f.length ? group(`${title} (${f.length})`) + f.map((x) => restRow(x.u as Unranked, x.pos, x.sc)).join('') : '';
  };
  let out = ranked.filter((e) => e.value >= 0).map((e) => rankedRow(e, maxValue, s)).join('');
  if (keep(base.model)) out += restRow(base as Unranked);
  out += ranked.filter((e) => e.value < 0).map((e) => rankedRow(e, maxValue, s)).join('');
  out += list('Outside your limits, ordered by value score', placed);
  out += list('Scored on one benchmark only, so no position', partial);
  const total = ranked.length + [...placed, ...partial].filter((x) => keep(x.u.model)).length;
  onCount(t.length ? `${total} ${total === 1 ? 'match' : 'matches'}` : '');
  if (t.length && !total) out += group(s.showAll ? 'No model name matches. Clear the filter to see everything.' : 'No ranked model matches. Try "Also show the rest".');
  // highlight the matched letters in model names
  if (!t.length) return out;
  // one pass over each name, so a second word never matches inside the <mark> tags
  const words = [...new Set(t.flat())].sort((x, y) => y.length - x.length);
  const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  return out.replace(/(<\/span>)([^<]+)(<\/span><span class="cell-sm">)/g, (_, a, name, b) => a + name.replace(re, '<mark>$&</mark>') + b);
}

function rankedRow(e: Entry, maxValue: number, s: UiState): string {
  const r = e.rank;
  const cls = r === 1 ? 'row-1' : r <= 3 ? 'row-top' : '';
  const rankCell = r <= 3 ? `<span class="place place-sm${r === 1 ? ' place-1' : ''}">${ORD[r - 1]}</span>` : `<span class="rank-n">#${r}</span>`;
  const barW = Math.max(4, (Math.max(0, e.value) / maxValue) * 100);
  const how = `${s.w}% × capability ${pct(e.capability)} + ${100 - s.w}% × saving ${pct(e.saving)} = ${e.value.toFixed(1)}`;
  return `<tr class="${cls}">
    <td>${rankCell}</td>
    <td>${modelCell(e.model, labOf(e.model), r <= 3 ? 'strong' : '')}</td>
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

function restRow(u: Unranked, pos = 0, sc: { value: number; partial: string } | null = null): string {
  const m = u.model;
  const b = u.isBaseline;
  return `<tr class="${b ? 'row-base' : 'row-rest'}">
    <td>${b ? '<span class="you-tag">You</span>' : `<span class="rank-n muted">${pos ? `#${pos}` : '—'}</span>`}</td>
    <td>${modelCell(m, b ? reasonText(u) : `${labOf(m)} · ${reasonText(u)}`, b ? 'strong' : 'dim')}</td>
    ${scoreCell('aa', m, u.deltas.aa, b)}${costCell('aa', m, u.deltas.aa, b)}
    ${scoreCell('cb', m, u.deltas.cb, b)}${costCell('cb', m, u.deltas.cb, b)}
    ${cell(b ? 'baseline' : sc ? sc.value.toFixed(1) : '—', b ? 'what you use now' : sc?.partial || (sc ? 'outside limits' : 'no data'))}
  </tr>`;
}

function modelCell(m: ModelRow, sub: string, cls: string): string {
  return `<div class="cell"><span class="model-n ${cls}"><span class="dot" style="background:${labColor(m)}"></span>${esc(m.name)}</span><span class="cell-sm">${esc(sub)}</span></div>`;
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
