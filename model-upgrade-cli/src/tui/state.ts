import { rank, type Cap, type RankBy, type RankOptions, type RankResult, type Scope } from '../core/rank.ts';
import { search } from '../core/search.ts';
import { cleanRoleName } from '../config.ts';
import type { View } from '../render/chart.ts';
import { fit, homeView, pan, zoom } from '../render/chart.ts';
import { tableRows } from '../render/views.ts';
import type { Loaded } from '../data/store.ts';
import { shownChart, type ChartKey } from '../core/rank.ts';
import type { ModelRow, SourceKey } from '../data/types.ts';

export type Focus = 'search' | 'filters' | 'table' | 'chart';
export const FOCUS_ORDER: Focus[] = ['search', 'filters', 'table', 'chart'];

export const CAP_PRESETS: [Cap, string][] = [[0, 'same'], [10, '+10%'], [25, '+25%'], [50, '+50%'], ['any', 'any']];
export const SCOPES: [Scope, string][] = [['AO', 'A+O'], ['A', 'Anthropic'], ['O', 'OpenAI'], ['AOX', 'All']];
export const RANKS: [RankBy, string][] = [['both', 'Both'], ['aa', 'AA'], ['cb', 'Cursor']];
export const GAINS: [number, string][] = [[0, '0'], [3, '+3'], [5, '+5'], [10, '+10']];
export const FILTER_ROWS = ['cap', 'vendors', 'rank', 'gain', 'capw', 'aaw'] as const;
export type FilterRow = (typeof FILTER_ROWS)[number];

export interface Match { name: string; role?: string; recent?: boolean }

export type Prompt = { kind: 'save' } | { kind: 'remove' } | { kind: 'name'; text: string };

export interface Drag { sx: number; sy: number; view: View; pw: number; ph: number }

export interface State {
  data: Loaded;
  roles: Record<string, string>;
  /** Writes roles to the config file; returns the path. Not set in tests. */
  saveRoles?: (roles: Record<string, string>) => string;
  baseline: string;
  recents: string[];
  query: string;
  popup: boolean;
  matchIdx: number;
  focus: Focus;
  filterRow: number;
  opts: RankOptions;
  chart: ChartKey;
  view: View | null;
  /** Model highlighted in the table and on the chart. */
  selected: string | null;
  scroll: number;
  showAll: boolean;
  /** Narrow layouts: show the chart instead of the table. */
  chartOnly: boolean;
  help: boolean;
  prompt: Prompt | null;
  drag: Drag | null;
  status: { text: string; kind: 'info' | 'error' } | null;
  refreshing: boolean;
  /** Auto-refresh period in minutes (0 = off) and when the last refresh ended. */
  autoMin?: number;
  lastRefresh?: number;
  quit: boolean;
}

export function initialState(data: Loaded, roles: Record<string, string>, baseline: string, opts: RankOptions): State {
  return {
    data, roles, baseline, recents: [], query: '', popup: false, matchIdx: 0, focus: 'search', filterRow: 0, opts,
    chart: 'blend', view: null, selected: null, scroll: 0, showAll: false, chartOnly: false, help: false, prompt: null,
    drag: null, status: null, refreshing: false, quit: false,
  };
}

export const models = (s: State) => s.data.dataset.models;
export const baselineModel = (s: State): ModelRow => models(s).find((m) => m.name === s.baseline) ?? models(s)[0];
export const result = (s: State): RankResult => rank(models(s), baselineModel(s), s.opts);
/** Role whose model is the current baseline, if any. */
export const baselineRole = (s: State) => Object.entries(s.roles).find(([, n]) => n === s.baseline)?.[0] ?? null;

export function matches(s: State): Match[] {
  const q = s.query.trim().toLowerCase();
  const roleHits: Match[] = Object.entries(s.roles).filter(([r]) => !q || r.toLowerCase().startsWith(q)).map(([role, name]) => ({ name, role }));
  if (!q) {
    const recent = s.recents.filter((n) => n !== s.baseline).map((name) => ({ name, recent: true }));
    return [...recent, ...roleHits].slice(0, 8);
  }
  return [...roleHits, ...search(models(s), s.query, 8).map((m) => ({ name: m.name }))].slice(0, 8);
}

export function stepCap(c: Cap, dir: 1 | -1): Cap {
  if (c === 'any') return dir > 0 ? 'any' : 100;
  const n = Math.round(c / 5) * 5 + dir * 5;
  if (n > 100) return 'any';
  return Math.max(-50, n);
}
const cycle = <T,>(list: [T, string][], cur: T, dir: number): T => {
  const i = list.findIndex(([v]) => v === cur);
  return list[(((i < 0 ? 0 : i) + dir) % list.length + list.length) % list.length][0];
};
export const clamp01 = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 10) / 10;

const toast = (s: State, text: string, kind: 'info' | 'error' = 'info') => { s.status = { text, kind }; };

export function setBaseline(s: State, name: string, status?: string) {
  if (s.baseline !== name) s.recents = [s.baseline, ...s.recents.filter((n) => n !== s.baseline && n !== name)].slice(0, 5);
  s.baseline = name;
  s.query = '';
  s.popup = false;
  s.matchIdx = 0;
  s.view = null;
  s.selected = null;
  s.scroll = 0;
  s.status = status ? { text: status, kind: 'info' } : null;
}

/** Options changed: keep the selection but scroll back to the top. */
export function touched(s: State) {
  s.scroll = 0;
}

export function setOpt<K extends keyof RankOptions>(s: State, k: K, v: RankOptions[K]) {
  s.opts[k] = v;
  touched(s);
}

export function adjustFilter(s: State, dir: 1 | -1, row: FilterRow = FILTER_ROWS[s.filterRow]) {
  const o = s.opts;
  if (row === 'cap') o.cap = stepCap(o.cap, dir);
  else if (row === 'vendors') o.scope = cycle(SCOPES, o.scope, dir);
  else if (row === 'rank') o.rankBy = cycle(RANKS, o.rankBy, dir);
  else if (row === 'gain') o.minGain = cycle(GAINS, o.minGain, dir);
  else if (row === 'capw') o.capabilityWeight = clamp01(o.capabilityWeight + dir * 0.1);
  else if (row === 'aaw') o.aaWeight = clamp01(o.aaWeight + dir * 0.1);
  touched(s);
}

/** Applies the empty-state fix (e.g. raise the cost cap to +15%). Returns true if there was one. */
export function applyFix(s: State): boolean {
  const d = result(s).diagnosis;
  if (!d?.fix) return false;
  Object.assign(s.opts, d.fix);
  touched(s);
  toast(s, `applied: ${d.fixLabel}`);
  return true;
}

export function openSearch(s: State) {
  s.focus = 'search';
  s.popup = true;
  s.matchIdx = 0;
}

export function pickMatch(s: State, i: number) {
  const m = matches(s)[i];
  if (m) setBaseline(s, m.name, m.role ? `role ${m.role}: ${m.name}` : undefined);
}

export function loadRole(s: State, idx: number) {
  const role = Object.entries(s.roles)[idx];
  if (role) setBaseline(s, role[1], `role ${role[0]}: ${role[1]}`);
}

export function saveRole(s: State, name: string) {
  const role = cleanRoleName(name);
  if (!role) { toast(s, 'role name is empty', 'error'); return; }
  s.roles = { ...s.roles, [role]: s.baseline };
  try {
    const path = s.saveRoles?.(s.roles);
    toast(s, `saved role ${role} = ${s.baseline}${path ? ` in ${path.split('/').pop()}` : ''}`);
  } catch (e) {
    toast(s, `could not save role: ${(e as Error).message}`, 'error');
  }
}

export function removeRole(s: State, role: string) {
  if (!(role in s.roles)) return;
  const { [role]: _gone, ...rest } = s.roles;
  s.roles = rest;
  try {
    const path = s.saveRoles?.(s.roles);
    toast(s, `removed role ${role}${path ? ` from ${path.split('/').pop()}` : ''}`);
  } catch (e) {
    toast(s, `could not remove role: ${(e as Error).message}`, 'error');
  }
}

/** Rows of the ranking table, in display order. */
export const rows = (s: State) => tableRows(result(s), s.showAll);

export function select(s: State, name: string | null, visible = 10) {
  s.selected = name;
  if (!name) return;
  const i = rows(s).findIndex((r) => r.model.name === name);
  if (i < 0) return;
  if (i < s.scroll) s.scroll = i;
  if (i >= s.scroll + visible) s.scroll = i - visible + 1;
}

function moveSel(s: State, d: number, visible: number) {
  const rs = rows(s);
  if (!rs.length) return;
  const i = rs.findIndex((r) => r.model.name === s.selected);
  const n = i < 0 ? (d > 0 ? 0 : rs.length - 1) : Math.min(rs.length - 1, Math.max(0, i + d));
  select(s, rs[n].model.name, visible);
}

/** Enter (or a second click) on a table row: use that model as yours. */
export function useSelected(s: State) {
  if (s.selected && s.selected !== s.baseline) setBaseline(s, s.selected, `baseline set to ${s.selected}`);
}

export const chartKey = (s: State) => shownChart(s.chart, result(s).baseline);
export const chartView = (s: State) => s.view ?? homeView(models(s), result(s), chartKey(s));
export const chartZoom = (s: State, f: number, fx = 0.5, fy = 0.5) => { s.view = zoom(chartView(s), chartKey(s), f, fx, fy); };
export const chartSource = (s: State, k: ChartKey) => { s.chart = k; s.view = null; };
export const chartFit = (s: State) => { s.view = fit(result(s), chartKey(s)); };

/** Keys that work in every panel except while typing in search. */
function globalKey(s: State, key: string): boolean {
  switch (key) {
    case 'q': s.quit = true; return true;
    case '?': s.help = !s.help; return true;
    case '/': openSearch(s); return true;
    case 'S': s.prompt = { kind: 'save' }; return true;
    case 'g': s.chartOnly = !s.chartOnly; return true;
    case 'enter': return applyFix(s);
  }
  if (/^[1-9]$/.test(key)) { loadRole(s, Number(key) - 1); return true; }
  return false;
}

const TABLE_KEYS = new Set(['x', 'j', 'k']);
const CHART_KEYS = new Set(['a', 'c', 'b', '+', '=', '-', '_', 'f', '0', 'h', 'j', 'k', 'l']);

/** Applies one key. Returns 'refresh' when the caller should start a data refresh. */
export function handleKey(s: State, key: string, tableVisible = 10): 'refresh' | void {
  if (key === 'ctrl-c') { s.quit = true; return; }
  if (s.prompt) return promptKey(s, key);
  if (key === 'ctrl-s') { s.help = false; s.popup = false; s.prompt = { kind: 'save' }; return; }
  if (s.help) { s.help = false; return; }
  if (key === 'tab' || key === 'shift-tab') {
    const i = FOCUS_ORDER.indexOf(s.focus);
    s.focus = FOCUS_ORDER[(i + (key === 'tab' ? 1 : FOCUS_ORDER.length - 1)) % FOCUS_ORDER.length];
    s.popup = false;
    if (s.focus === 'table' && !s.selected) moveSel(s, 1, tableVisible);
    return;
  }
  if (s.focus === 'search') {
    const ms = matches(s);
    if (key === 'up' || key === 'down') {
      if (!s.popup) { s.popup = true; s.matchIdx = 0; return; }
      s.matchIdx = key === 'up' ? Math.max(0, s.matchIdx - 1) : Math.min(Math.max(0, ms.length - 1), s.matchIdx + 1);
    } else if (key === 'enter') {
      if (s.popup && ms.length) pickMatch(s, s.matchIdx);
      else applyFix(s);
    } else if (key === 'esc') {
      s.query = ''; s.popup = false; s.matchIdx = 0; s.focus = 'table';
    } else if (key === 'backspace') { s.query = [...s.query].slice(0, -1).join(''); s.matchIdx = 0; s.popup = true; }
    else if (key === 'ctrl-u') { s.query = ''; s.matchIdx = 0; }
    else if ((key === 'left' || key === 'right') && !s.query) adjustFilter(s, key === 'right' ? 1 : -1, 'cap');
    else if (key === '/' && !s.query) openSearch(s);
    else if (key.length === 1 && key >= ' ' && !(key === ' ' && !s.query)) { s.query += key; s.matchIdx = 0; s.popup = true; }
    return;
  }
  if (key === 'r') return 'refresh';
  if (key === 'esc') return;
  if (s.focus === 'filters') {
    if (key === 'up') s.filterRow = Math.max(0, s.filterRow - 1);
    else if (key === 'down') s.filterRow = Math.min(FILTER_ROWS.length - 1, s.filterRow + 1);
    else if (key === 'left' || key === 'right') adjustFilter(s, key === 'right' ? 1 : -1);
    else if (key === ' ' || (key === 'enter' && result(s).ranked.length)) {
      if (FILTER_ROWS[s.filterRow] === 'cap') { s.opts.cap = cycle(CAP_PRESETS, s.opts.cap, 1); touched(s); }
      else adjustFilter(s, 1);
    } else if (!globalKey(s, key)) typeIntoSearch(s, key);
    return;
  }
  if (s.focus === 'table') {
    const page = Math.max(1, tableVisible);
    if (key === 'up' || key === 'k') moveSel(s, -1, page);
    else if (key === 'down' || key === 'j') moveSel(s, 1, page);
    else if (key === 'pgup') moveSel(s, -page, page);
    else if (key === 'pgdn') moveSel(s, page, page);
    else if (key === 'x') { s.showAll = !s.showAll; s.scroll = 0; }
    else if (key === 'enter' && s.selected && result(s).ranked.length) useSelected(s);
    else if (!globalKey(s, key)) typeIntoSearch(s, key);
    return;
  }
  if (s.focus === 'chart') {
    const v = chartView(s);
    if (key === 'left' || key === 'h') s.view = pan(v, chartKey(s), -0.15, 0);
    else if (key === 'right' || key === 'l') s.view = pan(v, chartKey(s), 0.15, 0);
    else if (key === 'up' || key === 'k') s.view = pan(v, chartKey(s), 0, 0.15);
    else if (key === 'down' || key === 'j') s.view = pan(v, chartKey(s), 0, -0.15);
    else if (key === 'a') chartSource(s, 'aa');
    else if (key === 'c') chartSource(s, 'cb');
    else if (key === 'b') chartSource(s, 'blend');
    else if (key === '+' || key === '=') chartZoom(s, 0.6);
    else if (key === '-' || key === '_') chartZoom(s, 1 / 0.6);
    else if (key === 'f') chartFit(s);
    else if (key === '0') s.view = null;
    else if (!globalKey(s, key)) typeIntoSearch(s, key);
  }
}

/** A printable key that is not a hotkey of the focused panel starts a search. */
function typeIntoSearch(s: State, key: string) {
  if (key.length !== 1 || key < ' ' || key === ' ') return;
  if (s.focus === 'table' && TABLE_KEYS.has(key)) return;
  if (s.focus === 'chart' && CHART_KEYS.has(key)) return;
  s.focus = 'search';
  s.query = key;
  s.popup = true;
  s.matchIdx = 0;
}

function promptKey(s: State, key: string) {
  const p = s.prompt!;
  if (key === 'esc') { s.prompt = null; return; }
  if (p.kind === 'save') {
    if (/^[1-9]$/.test(key)) {
      const role = Object.keys(s.roles)[Number(key) - 1];
      s.prompt = role ? null : { kind: 'name', text: '' };
      if (role) saveRole(s, role);
    } else if (key === 'n' || key === 'N') s.prompt = { kind: 'name', text: '' };
    else if (key === 'd' || key === 'D') s.prompt = { kind: 'remove' };
    return;
  }
  if (p.kind === 'remove') {
    if (/^[1-9]$/.test(key)) {
      const role = Object.keys(s.roles)[Number(key) - 1];
      if (role) { s.prompt = null; removeRole(s, role); }
    }
    return;
  }
  if (key === 'enter') { s.prompt = null; saveRole(s, p.text); }
  else if (key === 'backspace') p.text = [...p.text].slice(0, -1).join('');
  else if (key.length === 1 && key >= ' ' && p.text.length < 20) p.text += key;
}
