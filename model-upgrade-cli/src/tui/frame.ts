import { pctW, usd } from '../core/format.ts';
import type { RankResult } from '../core/rank.ts';
import { drawChart } from '../render/chart.ts';
import { Screen, type Style } from '../render/screen.ts';
import type { Theme } from '../render/theme.ts';
import { chip, decimals, drawCards, drawPodiumCompact, drawTable, drawVendorLine, fs, layoutTable, tableRows } from '../render/views.ts';
import { describeData } from '../data/store.ts';
import type { ChartKey } from '../core/rank.ts';
import type { SourceKey } from '../data/types.ts';
import {
  applyFix, baselineModel, baselineRole, CAP_PRESETS, chartFit, chartSource, chartZoom, clamp01, GAINS, loadRole, matches,
  openSearch, pickMatch, RANKS, removeRole, result, saveRole, SCOPES, select, setOpt, stepCap, useSelected, type FilterRow, type State,
  chartView,
} from './state.ts';

export const FILTERS_H = 6;
const LW = 12; // label column

export interface FrameInfo { tableVisible: number; chartShown: boolean }

const len = (s: string) => [...s].length;
const barBg = (t: Theme) => (t.name === 'dark' ? '#1b1f27' : '#eceef1');

/* ───────────────────────── Filters (4 rows on a grid) ───────────────────────── */

function rankLabel(r: RankResult, v: string, label: string) {
  if (v !== 'both' || r.options.rankBy !== 'both' || !r.fallbackReason || !r.effectiveRank) return label;
  return `Both→${r.effectiveRank === 'aa' ? 'AA' : 'CB'}`;
}

function drawFilters(s: Screen, x: number, y: number, w: number, st: State, r: RankResult, t: Theme) {
  const focused = st.focus === 'filters';
  s.box(x, y, w, FILTERS_H, { fg: focused ? t.accent : t.border }, 'Filters', { fg: focused ? t.accent : t.fg, bold: true });
  const ix = x + 2, maxX = x + w - 2;
  const o = st.opts;
  const rowOf: Record<FilterRow, number> = { cap: 0, vendors: 1, rank: 2, gain: 3, capw: 4, aaw: 5 };
  const label = (row: FilterRow, lx: number, yy: number, text: string) => {
    const on = focused && st.filterRow === rowOf[row];
    if (on) s.put(lx - 1, yy, '▸', { fg: t.accent, bold: true });
    s.text(lx, yy, text, on ? { fg: t.accent, bold: true } : { fg: t.muted });
  };
  // column stops shared by all chip rows, so options line up vertically
  const rankRow = RANKS.map(([v, l]) => [v, rankLabel(r, v, l)] as [string, string]);
  const grid = [CAP_PRESETS.map(([, l]) => l), SCOPES.map(([, l]) => l), rankRow.map(([, l]) => l)];
  const colW = [0, 1, 2, 3, 4].map((i) => Math.max(...grid.map((g) => (g[i] ? len(g[i]) + 2 : 0))) + 1);
  const stop = (i: number) => ix + LW + colW.slice(0, i).reduce((a, b) => a + b, 0);
  const row = <T,>(yy: number, list: [T, string][], cur: T, set: (v: T) => void, from = 0, dim = false) =>
    list.forEach(([v, l], i) => chip(s, stop(from + i), yy, l, v === cur, t, () => set(v), colW[from + i] - 1, dim));

  // 1. cost cap: presets, ‹ stepper ›, $ caps per source
  let yy = y + 1;
  label('cap', ix, yy, 'Cost cap');
  row(yy, CAP_PRESETS, o.cap, (v) => setOpt(st, 'cap', v));
  let cx = stop(5) + 2;
  const capTxt = o.cap === 'any' ? 'any' : `${o.cap > 0 ? '+' : o.cap < 0 ? '−' : '±'}${Math.abs(o.cap)}%`;
  s.text(cx, yy, '‹', { fg: t.accent, bold: true });
  s.region({ x: cx - 1, y: yy, w: 3, h: 1, id: 'cap-down', click: () => setOpt(st, 'cap', stepCap(o.cap, -1)) });
  s.text(cx + 2, yy, capTxt.padStart(5), { fg: t.fg, bold: true });
  s.text(cx + 8, yy, '›', { fg: t.accent, bold: true });
  s.region({ x: cx + 7, y: yy, w: 3, h: 1, id: 'cap-up', click: () => setOpt(st, 'cap', stepCap(o.cap, 1)) });
  cx += 12;
  if (r.effectiveRank === 'both' && o.cap !== 'any' && cx + 16 <= maxX) s.text(cx, yy, 'on blended cost', { fg: t.fg });
  for (const k of (r.effectiveRank === 'both' ? [] : ['aa', 'cb']) as SourceKey[]) {
    const c = r.caps[k];
    const lab = k === 'aa' ? 'AA' : 'Cursor';
    const txt = c === null ? `${lab} n/a` : c === Infinity ? `${lab} no cap` : `${lab} ≤ ${usd(c)}`;
    if (cx + len(txt) > maxX) break;
    cx = s.text(cx, yy, txt, { fg: c === null ? t.faint : t.fg }) + 3;
  }
  // 2. vendors
  yy++;
  label('vendors', ix, yy, 'Vendors');
  row(yy, SCOPES, o.scope, (v) => setOpt(st, 'scope', v));
  // 3. rank by + min gain (min gain starts at the 4th column stop)
  yy++;
  label('rank', ix, yy, 'Rank by');
  row(yy, rankRow as [typeof o.rankBy, string][], o.rankBy, (v) => setOpt(st, 'rankBy', v));
  const gx = stop(3);
  label('gain', gx, yy, 'Min gain');
  let gcx = gx + 10;
  for (const [v, l] of GAINS) gcx = chip(s, gcx, yy, l, o.minGain === v, t, () => setOpt(st, 'minGain', v)) + 1;
  if (gcx + 3 < maxX) s.text(gcx, yy, 'pts', { fg: t.faint });
  // 4. weights
  yy++;
  label('capw', ix, yy, 'Weights');
  const bar = (bx: number, frac: number, dim: boolean, set: (v: number) => void) => {
    const n = Math.round(frac * 10);
    for (let i = 0; i < 10; i++) s.put(bx + i, yy, i < n ? '█' : '░', { fg: i < n ? (dim ? t.faint : t.accent) : t.border });
    s.text(bx + 11, yy, pctW(frac).padStart(4), { fg: dim ? t.faint : t.fg, bold: !dim });
    s.region({ x: bx - 1, y: yy, w: 11, h: 1, id: 'bar', click: (ev) => set(clamp01((ev.x - bx + 1) / 10)) });
  };
  s.text(ix + LW, yy, 'Capability', { fg: focused && st.filterRow === 4 ? t.accent : t.muted, bold: focused && st.filterRow === 4 });
  bar(ix + LW + 11, o.capabilityWeight, false, (v) => setOpt(st, 'capabilityWeight', v));
  const dimAA = r.effectiveRank !== 'both';
  label('aaw', gx, yy, 'AA vs Cursor');
  bar(gx + 13, o.aaWeight, dimAA, (v) => setOpt(st, 'aaWeight', v));
  if (dimAA && gx + 32 + 16 < maxX) s.text(gx + 32, yy, 'only used for Both', { fg: t.faint });
  s.region({ x, y, w, h: 1, id: 'filters', click: () => { st.focus = 'filters'; } });
}

/* ───────────────────────── Bottom bar + footer ───────────────────────── */

const stat = (st: State, k: SourceKey) => {
  const b = baselineModel(st)[k];
  const lab = k === 'aa' ? 'AA' : 'Cursor';
  return b ? `${lab} ${fs(k, b.score, decimals(st.data.dataset.models)[k])} @ ${usd(b.cost)}` : `${lab} —`;
};

export const BAR_H = 3;

/** Boxed search field (3 rows) with the current model and a Save-as-role button. */
function drawBar(s: Screen, y: number, st: State, t: Theme) {
  const W = s.w;
  const focused = st.focus === 'search';
  const sw = Math.min(56, Math.max(32, Math.round(W * 0.34)));
  // search field
  s.box(0, y, sw, BAR_H, { fg: focused ? t.accent : t.border }, focused ? 'Search' : 'Search  (type or /)', { fg: focused ? t.accent : t.muted, bold: true });
  s.fill(1, y + 1, sw - 2, 1, { bg: barBg(t) });
  let cx = s.text(2, y + 1, '› ', { fg: t.accent, bold: true, bg: barBg(t) });
  if (st.query) cx = s.text(cx, y + 1, st.query, { fg: t.fg, bold: true, bg: barBg(t) }, sw - 7);
  if (focused) s.put(cx, y + 1, '▏', { fg: t.accent, bold: true, bg: barBg(t) });
  if (!st.query) s.text(cx + (focused ? 1 : 0), y + 1, 'type a model, e.g. luna max · son 5.6 low', { fg: t.faint, bg: barBg(t) }, sw - cx - 3);
  s.region({ x: 0, y, w: sw, h: BAR_H, id: 'search', click: () => openSearch(st) });
  // current model + save button
  const b = baselineModel(st);
  const role = baselineRole(st);
  const bx = sw + 1, bw = W - bx;
  s.box(bx, y, bw, BAR_H, { fg: t.border }, 'Your model', { fg: t.muted, bold: true });
  const btn = ' ★ Save as role  Ctrl+S ';
  const btnX = W - 2 - len(btn);
  cx = s.text(bx + 2, y + 1, '● ', { fg: t.vendor[b.vendor] });
  cx = s.text(cx, y + 1, b.name, { fg: t.fg, bold: true }, btnX - cx - 2);
  if (role && cx + len(role) + 4 < btnX) cx = s.text(cx + 1, y + 1, ` ${role} `, { fg: t.accentOn, bg: t.accentBg, bold: true });
  const stats = `${stat(st, 'aa')} · ${stat(st, 'cb')}`;
  if (cx + 3 + len(stats) < btnX - 2) s.text(cx + 3, y + 1, stats, { fg: t.muted });
  s.text(btnX, y + 1, btn, { fg: t.accentOn, bg: t.accentBg, bold: true });
  s.region({ x: btnX, y: y + 1, w: len(btn), h: 1, id: 'save-role', click: () => { st.prompt = { kind: 'save' }; } });
}

const KEYS: Record<string, [string, string][]> = {
  search: [['type', 'search'], ['↑↓', 'pick'], ['Enter', 'use'], ['Ctrl+S', 'save role'], ['Esc', 'leave'], ['Tab', 'panels'], ['?', 'help'], ['Ctrl+C', 'quit']],
  filters: [['↑↓', 'row'], ['←→', 'change'], ['/', 'search'], ['Tab', 'panels'], ['?', 'help'], ['q', 'quit']],
  table: [['↑↓', 'select'], ['Enter', 'use as mine'], ['x', 'all'], ['/', 'search'], ['Tab', 'panels'], ['?', 'help'], ['q', 'quit']],
  chart: [['drag/hjkl', 'pan'], ['wheel +/-', 'zoom'], ['f', 'fit'], ['a/c/b', 'AA/Cursor/blend'], ['?', 'help'], ['q', 'quit']],
};

function drawFooter(s: Screen, y: number, st: State, t: Theme, chartHidden: boolean) {
  let cx = 1;
  // saved roles: click or 1-9 to load, S to save the current model
  Object.keys(st.roles).slice(0, 9).forEach((role, i) => {
    const lab = `${i + 1} ${role}`;
    const on = baselineRole(st) === role;
    cx = chip(s, cx, y, lab, on, t, () => loadRole(st, i)) + 1;
  });
  cx += 1;
  if (st.status) {
    const txt = ` ${st.status.text} `;
    const sx = Math.max(cx, s.w - len(txt) - 1);
    s.text(sx, y, txt, { fg: st.status.kind === 'error' ? '#111318' : t.accentOn, bg: st.status.kind === 'error' ? '#e0b15c' : t.accentBg, bold: true }, s.w - sx - 1);
    return;
  }
  const keys = [...KEYS[st.focus]];
  if (chartHidden) keys.unshift(['g', st.chartOnly ? 'table' : 'chart']);
  const parts = keys.map(([k, d]) => [k, ` ${d}  `] as const);
  let total = parts.reduce((a, [k, d]) => a + len(k) + len(d), 0);
  while (parts.length && cx + total > s.w) { const p = parts.pop()!; total -= len(p[0]) + len(p[1]); }
  let kx = s.w - total;
  for (const [k, d] of parts) { kx = s.text(kx, y, k, { fg: t.accent, bold: true }); kx = s.text(kx, y, d, { fg: t.faint }); }
}

/* ───────────────────────── Popups ───────────────────────── */

function drawPopup(s: Screen, barY: number, st: State, t: Theme) {
  const ms = matches(st);
  const w = Math.min(s.w - 2, (ms.some((m) => m.role || m.recent) ? 16 : 0) + 79);
  const rows = Math.max(1, ms.length);
  const h = rows + 2;
  const x = 0, y = barY - h;
  s.fill(x, y, w, h, { bg: t.name === 'dark' ? '#14171d' : '#ffffff' });
  s.block(x, y, w, h);
  const title = st.query ? `${ms.length} match${ms.length === 1 ? '' : 'es'}` : 'Recent and saved roles';
  s.box(x, y, w, h, { fg: t.accent }, title, { fg: t.accent, bold: true });
  s.text(x + w - 26, y + h - 1, ' ↑↓ Enter · click · Esc ', { fg: t.faint });
  if (!ms.length) { s.text(x + 2, y + 1, 'No model matches. Try fewer letters, e.g. "son 5.6" or "o5.5 l".', { fg: t.muted }, w - 4); return; }
  const models = st.data.dataset.models;
  const dec = decimals(models);
  const roleIdx = (r: string) => Object.keys(st.roles).indexOf(r) + 1;
  const hasTag = ms.some((m) => m.role || m.recent);
  ms.forEach((m, i) => {
    const yy = y + 1 + i;
    const sel = i === st.matchIdx;
    const mm = models.find((q) => q.name === m.name);
    const base: Style = sel ? { fg: t.selFg, bg: t.selBg, bold: true } : { fg: t.fg };
    if (sel) s.fill(x + 1, yy, w - 2, 1, { bg: t.selBg });
    let cx = x + 2;
    const tag = m.role ? `${roleIdx(m.role)} ${m.role}` : m.recent ? 'recent' : '';
    if (hasTag) {
      s.text(cx, yy, tag, sel ? base : { fg: m.role ? t.accent : t.faint, bold: !!m.role }, 15);
      cx += 16;
    }
    s.text(cx, yy, '●', sel ? { ...base, fg: mm ? t.vendor[mm.vendor] : t.fg } : { fg: mm ? t.vendor[mm.vendor] : t.fg });
    s.text(cx + 2, yy, m.name, base, 28);
    cx += 31;
    for (const k of ['aa', 'cb'] as SourceKey[]) {
      const v = mm?.[k];
      const lab = k === 'aa' ? 'AA' : 'Cursor';
      s.text(cx, yy, lab, sel ? base : { fg: t.faint });
      const right = v ? `${fs(k, v.score, dec[k]).padStart(5)} @ ${usd(v.cost).padStart(6)}` : '   —';
      s.text(cx + len(lab) + 1, yy, right, sel ? base : { fg: v ? t.muted : t.faint });
      cx += len(lab) + 1 + 14 + 3;
    }
    s.region({ x: x + 1, y: yy, w: w - 2, h: 1, id: `match:${i}`, click: () => pickMatch(st, i) });
  });
}

function drawPrompt(s: Screen, barY: number, st: State, t: Theme) {
  const p = st.prompt!;
  const w = Math.min(s.w - 2, 110), h = p.kind === 'name' ? 4 : 5, x = 0, y = barY - h;
  s.fill(x, y, w, h, { bg: t.name === 'dark' ? '#14171d' : '#ffffff' });
  s.block(x, y, w, h);
  const title = p.kind === 'remove' ? 'Remove a role' : p.kind === 'name' ? `New role for ${baselineModel(st).name}` : `Save ${baselineModel(st).name} as a role`;
  s.box(x, y, w, h, { fg: p.kind === 'remove' ? t.bad : t.accent }, title, { fg: p.kind === 'remove' ? t.bad : t.accent, bold: true });
  if (p.kind === 'save' || p.kind === 'remove') {
    const del = p.kind === 'remove';
    let cx = x + 2;
    Object.keys(st.roles).slice(0, 9).forEach((role, i) => {
      cx = chip(s, cx, y + 1, `${i + 1} ${del ? '× ' : ''}${role}`, false, t, () => { st.prompt = null; if (del) removeRole(st, role); else saveRole(st, role); }) + 1;
    });
    if (!del) {
      cx = chip(s, cx, y + 1, 'n new role…', false, t, () => { st.prompt = { kind: 'name', text: '' }; }) + 1;
      chip(s, cx, y + 1, 'd remove a role…', false, t, () => { st.prompt = { kind: 'remove' }; });
    }
    s.text(x + 2, y + 2, del ? 'Click a role (or press its number) to remove it · Esc cancels'
      : 'Click a role (or press its number) to set it to this model · n new role · d remove · Esc cancels', { fg: t.faint }, w - 4);
    s.text(x + 2, y + 3, Object.entries(st.roles).slice(0, 9).map(([r, n], i) => `${i + 1} ${r} = ${n}`).join('   '), { fg: t.muted }, w - 4);
  } else {
    let cx = s.text(x + 2, y + 1, 'Role name: ', { fg: t.muted });
    cx = s.text(cx, y + 1, p.text, { fg: t.fg, bold: true });
    s.put(cx, y + 1, '▏', { fg: t.accent, bold: true });
    s.text(x + 2, y + 2, 'Enter saves · Esc cancels · then press its number (1-9) to load it', { fg: t.faint }, w - 4);
  }
}

function drawHelp(s: Screen, t: Theme) {
  const lines: [string, string][] = [
    ['type  or  /', 'search models: "son 5.6 med", "gpt sol x", "o5.5 l"'],
    ['↑↓  Enter  click', 'pick a match or saved role and use it as your model'],
    ['1-9', 'load saved role 1-9 (also: click a role chip at the bottom)'],
    ['Ctrl+S  S  ★', 'roles: set one to your current model · n add a new role · d remove one'],
    ['Tab / Shift+Tab', 'move between search, Filters, Ranking and Chart'],
    ['←→  ↑↓', 'Filters: change the selected row · cost cap ±5%'],
    ['click chips', 'set filters · ‹ › steps the cost cap · click a bar to set a weight'],
    ['click a row', 'select it (shown on the chart) · click again or Enter: use as yours'],
    ['x', 'Ranking: show models that do not qualify, with the reason'],
    ['wheel  drag', 'scroll the table · zoom the chart at the pointer · drag to pan'],
    ['a c b  + -  f  0', 'chart: AA / Cursor / blend, zoom, fit to top 6, reset'],
    ['r', 'refresh data from the sources (needs network)'],
    ['q  Ctrl+C', 'quit'],
  ];
  const w = Math.min(s.w - 4, 88), h = lines.length + 8;
  const x = Math.floor((s.w - w) / 2), y = Math.max(1, Math.floor((s.h - h) / 2));
  s.fill(x, y, w, h, { bg: t.name === 'dark' ? '#14171d' : '#ffffff' });
  s.block(x, y, w, h);
  s.box(x, y, w, h, { fg: t.accent, bold: true }, 'Help');
  lines.forEach(([k, d], i) => { s.text(x + 3, y + 2 + i, k, { fg: t.accent, bold: true }); s.text(x + 22, y + 2 + i, d, { fg: t.fg }, w - 25); });
  const n = lines.length + 2;
  s.text(x + 3, y + n + 1, 'Ranking: keep models within the cost cap that beat yours by ≥ min gain (in Both, on the', { fg: t.muted }, w - 6);
  s.text(x + 3, y + n + 2, 'blended score and cost), then value = w·capability gain% + (1−w)·cost saving%.', { fg: t.muted }, w - 6);
  s.text(x + 3, y + n + 3, 'Mouse is on: to select text, hold Option (iTerm2, Terminal) or Shift (most others).', { fg: t.faint }, w - 6);
  s.text(x + 3, y + n + 4, 'Any key closes.', { fg: t.faint }, w - 6);
}

/* ───────────────────────── Frame ───────────────────────── */

function drawHeader(s: Screen, st: State, t: Theme) {
  let cx = s.text(1, 0, 'model-upgrade', { fg: t.fg, bold: true });
  cx = s.text(cx, 0, '  ', {});
  if (st.data.origin === 'sample') cx = s.text(cx, 0, ' SAMPLE DATA ', { fg: '#111318', bg: '#e0b15c', bold: true }) + 1;
  const desc = describeData(st.data).replace(/^SAMPLE data \(bundled, offline\) · /, '');
  const ago = st.lastRefresh ? Math.floor((Date.now() - st.lastRefresh) / 60_000) : null;
  const auto = st.autoMin ? `auto every ${st.autoMin} min${ago !== null ? ` · last ${ago ? `${ago} min ago` : 'just now'}` : ''} · ` : '';
  const right = st.refreshing ? 'refreshing…' : `${auto}r refresh   ? help`;
  s.text(cx, 0, desc, { fg: t.muted }, s.w - cx - right.length - 3);
  s.textR(s.w - 1, 0, right, { fg: st.refreshing ? t.accent : t.faint, bold: st.refreshing });
  s.region({ x: s.w - 7, y: 0, w: 7, h: 1, id: 'help', click: () => { st.help = true; } });
}

export function renderFrame(st: State, W: number, H: number, t: Theme): { screen: Screen; info: FrameInfo } {
  const s = new Screen(W, H);
  const r = result(st);
  if (W < 80 || H < 24) {
    s.text(1, 1, `Terminal too small (${W}×${H}). Need at least 80×24; 150×44 is ideal.`, { fg: t.bad, bold: true });
    s.text(1, 3, 'Resize the window, or run a one-shot query: model-upgrade "opus 5.5 low"', { fg: t.muted });
    return { screen: s, info: { tableVisible: 1, chartShown: false } };
  }
  const dec = decimals(st.data.dataset.models);
  let tableVisible = 10;
  const onSelect = (name: string) => { st.focus = 'table'; select(st, name, tableVisible); };
  const onRow = (name: string) => {
    if (st.selected === name && st.focus === 'table') useSelected(st);
    else onSelect(name);
  };
  const onFix = () => { applyFix(st); };

  drawHeader(s, st, t);
  drawFilters(s, 0, 1, W, st, r, t);
  let y = 1 + FILTERS_H;
  if (r.notice) {
    s.text(1, y, 'ⓘ ', { fg: t.accent, bold: true });
    s.text(3, y, r.notice, { fg: t.fg }, W - 4);
    y++;
  }
  const cardCtx = { dec, selected: st.selected, onSelect, onFix };
  if (H >= 36 && W >= 105) y += drawCards(s, 0, y, W, r, t, cardCtx);
  else y += drawPodiumCompact(s, 1, y, W - 2, r, t, cardCtx);
  drawVendorLine(s, 1, y, W - 2, r, t, onSelect);
  y += 1;
  const barY = H - 1 - BAR_H;
  const bh = barY - y;
  // table + chart side by side when the chart gets at least 40 columns
  const rowsAll = tableRows(r, st.showAll);
  // Fixed split that depends only on the window width, never on the data, so switching role or model never
  // moves the panels: the table gets ~55% (at least TABLE_MIN columns), the chart the rest.
  const TABLE_MIN = 106;
  const side = W >= 140;
  const need = side ? Math.max(TABLE_MIN, Math.round(W * 0.55)) : 0;
  const tableCtx = {
    showAll: st.showAll, scroll: st.scroll, selected: st.selected, focused: st.focus === 'table', dec,
    onRow, onScroll: (d: number) => { st.scroll = Math.max(0, Math.min(Math.max(0, rowsAll.length - 1 - tableVisible), st.scroll + d)); },
    onToggleAll: () => { st.showAll = !st.showAll; st.scroll = 0; },
  };
  const chartCtx = {
    selected: st.selected,
    onSource: (k: ChartKey) => chartSource(st, k),
    onZoom: (f: number, fx: number, fy: number) => chartZoom(st, f, fx, 1 - fy),
    onFit: () => chartFit(st),
    onReset: () => { st.view = null; },
    onPress: (ev: { x: number; y: number }, p: { pw: number; ph: number }) => { st.focus = 'chart'; st.drag = { sx: ev.x, sy: ev.y, view: chartView(st), pw: p.pw, ph: p.ph }; },
    onPoint: (name: string | null) => { st.focus = 'chart'; select(st, name, tableVisible); },
  };
  let chartShown = false;
  if (side) {
    const tw = need;
    tableVisible = drawTable(s, 0, y, tw, bh, r, t, tableCtx).visible;
    drawChart(s, tw + 1, y, W - tw - 1, bh, st.data.dataset.models, r, st.chart, st.view, t, st.focus === 'chart', chartCtx);
    chartShown = true;
  } else if (st.chartOnly || st.focus === 'chart') {
    drawChart(s, 0, y, W, bh, st.data.dataset.models, r, st.chart, st.view, t, st.focus === 'chart', chartCtx);
    chartShown = true;
  } else {
    tableVisible = drawTable(s, 0, y, W, bh, r, t, tableCtx).visible;
  }
  drawBar(s, barY, st, t);
  drawFooter(s, H - 1, st, t, !side);
  if (st.prompt) drawPrompt(s, barY, st, t);
  else if (st.focus === 'search' && st.popup) drawPopup(s, barY, st, t);
  if (st.help) drawHelp(s, t);
  return { screen: s, info: { tableVisible, chartShown } };
}

