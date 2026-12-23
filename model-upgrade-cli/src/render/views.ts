import type { Entry, RankResult, SourceDelta } from '../core/rank.ts';
import { MINUS, ordinal, pct, RANK_LABEL, shortName, usd, value1 } from '../core/format.ts';
import type { ModelRow, SourceKey } from '../data/types.ts';
import { VENDOR_NAME } from '../data/types.ts';

import type { MouseEv, Screen, Style } from './screen.ts';
import type { Theme } from './theme.ts';

const len = (s: string) => [...s].length;
const padL = (s: string, n: number) => ' '.repeat(Math.max(0, n - len(s))) + s;
const padR = (s: string, n: number) => s + ' '.repeat(Math.max(0, n - len(s)));

/* ───────────────────────── Number formats ───────────────────────── */

/** Decimals per source: 0 when every score in the dataset is a whole number, else 1. Keeps decimal points aligned. */
export type Dec = Record<SourceKey, number>;
export function decimals(models: ModelRow[]): Dec {
  const d = (k: SourceKey) => (models.every((m) => !m[k] || Number.isInteger(m[k]!.score)) ? 0 : 1);
  return { aa: d('aa'), cb: d('cb') };
}
const sg = (x: number, dec: number) => {
  const r = Number(Math.abs(x).toFixed(dec));
  return r === 0 ? '±' : x > 0 ? '+' : MINUS;
};
/** Score: "48", "57%", or with one decimal "48.5". */
export const fs = (k: SourceKey, x: number, dec: number) => x.toFixed(dec) + (k === 'cb' ? '%' : '');
/** Points: "+17", "−5.5". */
export const fd = (x: number, dec: number) => `${sg(x, dec)}${Math.abs(x).toFixed(dec)}`;

/* ───────────────────────── Chips ───────────────────────── */

/** "[label]" chip; inverse when on. Returns x after it. */
export function chip(s: Screen, x: number, y: number, label: string, on: boolean, t: Theme, click?: (ev: MouseEv) => void, w = len(label) + 2, dim = false): number {
  const st: Style = on ? { fg: t.selFg, bg: dim ? t.muted : t.selBg, bold: true } : { fg: dim ? t.faint : t.muted };
  const txt = on ? ` ${label} ` : `[${label}]`;
  s.text(x, y, padR(txt, w), on ? st : {}, w);
  if (!on) {
    s.put(x, y, '[', { fg: t.border });
    s.text(x + 1, y, label, st);
    s.put(x + 1 + len(label), y, ']', { fg: t.border });
  }
  if (click) s.region({ x, y, w: len(txt), h: 1, click });
  return x + w;
}

/* ───────────────────────── Top-3 cards ───────────────────────── */

export const CARD_H = 7;

export interface CardCtx {
  dec: Dec;
  selected: string | null;
  onSelect?: (name: string) => void;
  onFix?: () => void;
}

interface Metric { label: string; d: string; from: string; to: string; ink: string; note?: string }

function metrics(e: Entry, r: RankResult, t: Theme, dec: Dec, short: boolean): Metric[] {
  const out: Metric[] = [];
  for (const k of ['aa', 'cb'] as SourceKey[]) {
    const lab = short ? (k === 'aa' ? ['AA score', 'AA cost'] : ['Cursor', 'Cursor $']) : k === 'aa' ? ['Intelligence', 'AA cost'] : ['CursorBench', 'Cursor cost'];
    const d = e.deltas[k];
    if (!d) {
      const note = !r.baseline[k] ? `you: not in ${k === 'aa' ? 'AA' : 'Cursor'}` : `not in ${k === 'aa' ? 'AA' : 'Cursor'}`;
      out.push({ label: lab[0], d: '—', from: '', to: '', ink: t.faint, note }, { label: lab[1], d: '—', from: '', to: '', ink: t.faint });
      continue;
    }
    out.push({ label: lab[0], d: `${fd(d.pts, dec[k])} pts`, from: fs(k, d.from, dec[k]), to: fs(k, d.to, dec[k]), ink: d.pts > 0 ? t.good : d.pts < 0 ? t.bad : t.muted });
    out.push({ label: lab[1], d: pct(d.costPct), from: usd(d.costFrom), to: usd(d.costTo), ink: Math.round(d.costPct) <= 0 ? t.good : t.bad });
  }
  return out;
}

/** Card columns: label 13 | delta 9 (right) | gap 2 | from 6 (right) | " → " | to 6 (right). Narrow cards: label 9, gap 1. */
export const CARD_COLS = { label: 13, delta: 9, gap: 2, from: 6, to: 6 };
export const CARD_COLS_NARROW = { label: 9, delta: 9, gap: 1, from: 6, to: 6 };

const wrap = (text: string, w: number): string[] => {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && len(line) + 1 + len(word) > w) { out.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
};

export function drawCard(s: Screen, x: number, y: number, w: number, place: number, e: Entry | null, r: RankResult, t: Theme, c: CardCtx) {
  const first = place === 1;
  const sel = !!e && c.selected === e.model.name;
  s.box(x, y, w, CARD_H, sel ? { fg: t.accent, bold: true } : first ? { fg: t.accent } : { fg: t.border });
  const ix = x + 2, iw = w - 4;
  // badge + name in the top border
  let bx = s.text(x + 2, y, ` ${ordinal(place)} `, first ? { fg: t.accentOn, bg: t.accentBg, bold: true } : { fg: t.accent, bold: true });
  if (!e) {
    s.text(bx + 1, y, place === 1 ? ' Nothing qualifies ' : ' No other model qualifies ', { fg: t.muted }, w - (bx - x) - 3);
    if (place === 1 && r.diagnosis) {
      const lines = wrap(r.diagnosis.text, iw).slice(0, 4);
      lines.forEach((l, i) => s.text(ix, y + 1 + i, l, { fg: i === 0 ? t.fg : t.muted }, iw));
      if (r.diagnosis.fix && c.onFix) {
        const lab = ` ${r.diagnosis.fixLabel} `;
        const fx = s.text(ix, y + 5, lab, { fg: t.accentOn, bg: t.accentBg, bold: true });
        s.region({ x: ix, y: y + 5, w: len(lab), h: 1, id: 'fix', click: () => c.onFix!() });
        s.text(fx + 2, y + 5, 'click or press Enter', { fg: t.faint }, ix + iw - fx - 2);
      }
    }
    return;
  }
  bx = s.text(bx + 1, y, ' ● ', { fg: t.vendor[e.model.vendor] });
  s.text(bx, y, `${e.model.name} `, { fg: t.fg, bold: true }, x + w - 2 - bx);
  // row 1: value | gain | cost (averaged over both sources in Both mode)
  const yy = y + 1;
  const narrow = iw < 41;
  const avg = r.effectiveRank === 'both' && !narrow ? 'avg ' : '';
  s.text(ix, yy, 'value', { fg: t.muted });
  s.textR(ix + 10, yy, value1(e.value), { fg: t.accent, bold: true });
  const gx = s.text(ix + (narrow ? 12 : 13), yy, `${avg}gain`, { fg: t.muted });
  s.textR(gx + 6, yy, pct(e.capability), { fg: e.capability > 0 ? t.good : t.bad, bold: true });
  if (gx + 6 + 3 + len(avg) + 10 <= ix + iw) {
    const cx = s.text(gx + 6 + (narrow ? 1 : 3), yy, `${avg}cost`, { fg: t.muted });
    s.textR(cx + 6, yy, pct(-e.saving), { fg: Math.round(-e.saving) <= 0 ? t.good : t.bad, bold: true });
  }
  // rows 2-5: metrics on a fixed grid
  const C = narrow ? CARD_COLS_NARROW : CARD_COLS;
  const xd = ix + C.label + C.delta, xf = xd + C.gap + C.from, xa = xf + 1, xt = xa + 2 + C.to;
  metrics(e, r, t, c.dec, narrow).forEach((m, i) => {
    const ry = y + 2 + i;
    s.text(ix, ry, m.label, { fg: t.muted });
    s.textR(xd, ry, m.d, { fg: m.ink, bold: true });
    if (m.note) { s.text(xd + C.gap, ry, m.note, { fg: t.faint }, ix + iw - xd - C.gap); return; }
    if (!m.from) return;
    s.textR(xf, ry, m.from, { fg: t.muted });
    s.text(xa, ry, '→', { fg: t.faint });
    s.textR(xt, ry, m.to, { fg: t.fg, bold: true });
  });
  if (c.onSelect) s.region({ x, y, w, h: CARD_H, id: `card:${place}`, click: () => c.onSelect!(e.model.name) });
}

export function drawCards(s: Screen, x: number, y: number, w: number, r: RankResult, t: Theme, c: CardCtx): number {
  const gap = 1;
  if (w >= 105) {
    const cw = Math.floor((w - 2 * gap) / 3);
    for (let i = 0; i < 3; i++) drawCard(s, x + i * (cw + gap), y, i === 2 ? w - 2 * (cw + gap) : cw, i + 1, r.ranked[i] ?? null, r, t, c);
    return CARD_H;
  }
  for (let i = 0; i < 3; i++) drawCard(s, x, y + i * CARD_H, Math.min(w, 70), i + 1, r.ranked[i] ?? null, r, t, c);
  return CARD_H * 3;
}

/** One line per top-3 entry, for short terminals. */
export function drawPodiumCompact(s: Screen, x: number, y: number, w: number, r: RankResult, t: Theme, c: CardCtx): number {
  if (!r.ranked.length) {
    s.text(x, y, ' 1st ', { fg: t.accentOn, bg: t.accentBg, bold: true });
    s.text(x + 6, y, r.diagnosis?.text ?? 'Nothing qualifies', { fg: t.fg }, w - 6);
    if (r.diagnosis?.fix && c.onFix) {
      const lab = ` ${r.diagnosis.fixLabel} `;
      s.text(x + 6, y + 1, lab, { fg: t.accentOn, bg: t.accentBg, bold: true });
      s.region({ x: x + 6, y: y + 1, w: len(lab), h: 1, id: 'fix', click: () => c.onFix!() });
      s.text(x + 8 + len(lab), y + 1, 'click or press Enter', { fg: t.faint });
    }
    return 3;
  }
  for (let i = 0; i < 3; i++) {
    const e = r.ranked[i];
    const badge = ` ${ordinal(i + 1)} `;
    let cx = s.text(x, y + i, badge, i === 0 ? { fg: t.accentOn, bg: t.accentBg, bold: true } : { fg: t.accent, bold: true });
    if (!e) { s.text(cx + 1, y + i, '—', { fg: t.muted }); continue; }
    cx = s.text(cx + 1, y + i, '● ', { fg: t.vendor[e.model.vendor] });
    cx = s.text(cx, y + i, padR(e.model.name, 27), { fg: t.fg, bold: c.selected === e.model.name });
    cx = s.text(cx, y + i, 'value ', { fg: t.muted });
    cx = s.text(cx, y + i, padL(value1(e.value), 5), { fg: t.accent, bold: true });
    cx = s.text(cx, y + i, '   gain ', { fg: t.muted });
    cx = s.text(cx, y + i, padL(pct(e.capability), 5), { fg: t.good });
    cx = s.text(cx, y + i, '   cost ', { fg: t.muted });
    s.text(cx, y + i, padL(pct(-e.saving), 5), { fg: Math.round(-e.saving) <= 0 ? t.good : t.bad });
    if (c.onSelect) s.region({ x, y: y + i, w, h: 1, click: () => c.onSelect!(e.model.name) });
  }
  return 3;
}

/* ───────────────────── Best per vendor line ───────────────────── */

export function drawVendorLine(s: Screen, x: number, y: number, w: number, r: RankResult, t: Theme, onSelect?: (name: string) => void) {
  let cx = x;
  const vs = (['A', 'O'] as const).filter((v) => r.options.scope.includes(v));
  for (const v of vs) {
    const b = r.best[v];
    cx = s.text(cx, y, '● ', { fg: t.vendor[v] });
    cx = s.text(cx, y, `Best ${VENDOR_NAME[v]}  `, { fg: t.muted });
    if (b) {
      const x0 = cx;
      cx = s.text(cx, y, `#${b.rank} ${b.entry.model.name}`, { fg: t.fg, bold: true });
      if (onSelect) s.region({ x: x0, y, w: cx - x0, h: 1, click: () => onSelect(b.entry.model.name) });
    } else cx = s.text(cx, y, 'none qualifies', { fg: t.faint });
    cx = s.text(cx, y, '     ', {});
  }
  const eff = r.effectiveRank;
  const by = eff && eff !== r.options.rankBy ? `${RANK_LABEL[eff]} (fallback)` : RANK_LABEL[r.options.rankBy];
  const right = `${r.ranked.length} beat yours · ranked by ${by}`;
  if (cx + len(right) + 2 <= x + w) s.textR(x + w, y, right, { fg: t.faint });
}

/* ───────────────────────── Ranking table ───────────────────────── */

export interface TableRow {
  kind: 'ranked' | 'baseline' | 'other';
  model: ModelRow;
  rank: number | null;
  value: number | null;
  /** Short reason for "other" rows. */
  note: string;
  deltas: Record<SourceKey, SourceDelta | null>;
}

/** Your model first, then the ranking, then (optionally) models that did not qualify. */
export function tableRows(r: RankResult, showAll: boolean): TableRow[] {
  const base = r.unranked.find((u) => u.isBaseline);
  // Your model sits where its own value (0: no gain, no saving) falls in the ranking, not pinned on top.
  const you: TableRow = { kind: 'baseline', model: r.baseline, rank: null, value: null, note: 'your model', deltas: base?.deltas ?? { aa: null, cb: null } };
  const rows: TableRow[] = [];
  for (const e of r.ranked) {
    if (e.value < 0 && !rows.includes(you)) rows.push(you);
    rows.push({ kind: 'ranked', model: e.model, rank: e.rank, value: e.value, note: '', deltas: e.deltas });
  }
  if (!rows.includes(you)) rows.push(you);
  if (showAll) for (const u of r.unranked) if (!u.isBaseline) rows.push({ kind: 'other', model: u.model, rank: null, value: null, note: u.short, deltas: u.deltas });
  return rows;
}

export type Density = 'full' | 'compact';

/** Fixed column widths for one rendering of the table. */
export interface TableLayout {
  density: Density;
  nameW: number;
  /** per source: delta, from, to widths for the score; pct, from, to widths for cost */
  sc: Record<SourceKey, { d: number; f: number; t: number }>;
  cost: Record<SourceKey, { p: number; f: number; t: number }>;
  reasonW: number;
  total: number;
  dec: Dec;
  /** gap between delta and from→to (2, or 1 when tight) */
  gap: number;
}

const SEP = ' │ ';

function scoreParts(row: TableRow, k: SourceKey, dec: Dec) {
  const m = row.model[k], d = row.deltas[k];
  if (!m) return null;
  if (row.kind === 'baseline' || !d) return { d: '', f: '', t: fs(k, m.score, dec[k]) };
  return { d: fd(d.pts, dec[k]), f: fs(k, d.from, dec[k]), t: fs(k, d.to, dec[k]) };
}
function costParts(row: TableRow, k: SourceKey) {
  const m = row.model[k], d = row.deltas[k];
  if (!m) return null;
  if (row.kind === 'baseline' || !d) return { p: '', f: '', t: usd(m.cost) };
  return { p: pct(d.costPct), f: usd(d.costFrom), t: usd(d.costTo) };
}

const HEAD: Record<Density, Record<SourceKey, [string, string]>> = {
  full: { aa: ['Intelligence', 'AA $/task'], cb: ['CursorBench', 'Cursor $/task'] },
  compact: { aa: ['Intelligence', 'AA $/task'], cb: ['CursorBench', 'Cursor $'] },
};

function blockW(l: Pick<TableLayout, 'sc' | 'cost' | 'density' | 'gap'>, k: SourceKey) {
  const a = l.sc[k], c = l.cost[k], g = l.gap;
  const sw = a.d + g + a.f + 3 + a.t;
  const cw = l.density === 'full' ? c.p + g + c.f + 3 + c.t : c.p + g + c.t;
  return { sw: Math.max(sw, len(HEAD[l.density][k][0])), cw: Math.max(cw, len(HEAD[l.density][k][1])) };
}

/** Prefix: rank 3, gap 1, dot 1, gap 1, name, gap 2, value 5. */
const prefixW = (nameW: number) => 3 + 1 + 1 + 1 + nameW + 2 + 5;

export function layoutTable(rows: TableRow[], w: number, dec: Dec, showReasons: boolean): TableLayout {
  const mk = (density: Density, gap = 2, maxName = density === 'full' ? 28 : 22): TableLayout => {
    const names = rows.map((r) => (density === 'compact' ? shortName(r.model.name) : r.model.name));
    const nameW = Math.min(Math.max(12, ...names.map(len)), maxName);
    const sc = {} as TableLayout['sc'], cost = {} as TableLayout['cost'];
    for (const k of ['aa', 'cb'] as SourceKey[]) {
      const ps = rows.map((r) => scoreParts(r, k, dec)).filter((p) => p !== null);
      const cs = rows.map((r) => costParts(r, k)).filter((p) => p !== null);
      sc[k] = { d: Math.max(3, ...ps.map((p) => len(p.d))), f: Math.max(2, ...ps.map((p) => len(p.f))), t: Math.max(2, ...ps.map((p) => len(p.t))) };
      cost[k] = { p: Math.max(4, ...cs.map((p) => len(p.p))), f: Math.max(5, ...cs.map((p) => len(p.f))), t: Math.max(5, ...cs.map((p) => len(p.t))) };
    }
    const l = { density, nameW, sc, cost, reasonW: 0, total: 0, dec, gap };
    const a = blockW(l, 'aa'), b = blockW(l, 'cb');
    const reasons = showReasons ? Math.max(8, ...rows.filter((r) => r.kind === 'other').map((r) => len(r.note))) : 0;
    l.reasonW = reasons;
    l.total = 1 + prefixW(nameW) + SEP.length + a.sw + 3 + a.cw + SEP.length + b.sw + 3 + b.cw + (reasons ? SEP.length + reasons : 0) + 1;
    return l;
  };
  const full = mk('full');
  if (full.total <= w) return full;
  let c = mk('compact');
  if (c.total > w) c = mk('compact', 1);
  if (c.total > w) c = mk('compact', 1, Math.max(12, c.nameW - (c.total - w)));
  if (c.total > w && c.reasonW) {
    const cut = Math.min(c.reasonW - 6, c.total - w);
    c.reasonW -= cut;
    c.total -= cut;
  }
  // The "Why not" column must not cost model names: if keeping it truncates names or leaves it too narrow to
  // read, lay the table out without it (the panel width is fixed by the window, never by the data).
  if (showReasons) {
    const plain = layoutTable(rows, w, dec, false);
    if (c.total > w || c.reasonW < 14 || c.nameW < plain.nameW) return plain;
  }
  return c;
}

/** x positions of every column. */
function cols(l: TableLayout, x: number) {
  const rank = x + 1, dot = rank + 4, name = dot + 2, value = name + l.nameW + 2;
  let cx = value + 5 + SEP.length;
  const blocks = {} as Record<SourceKey, { score: number; cost: number; end: number }>;
  const seps: number[] = [value + 5 + 1];
  for (const k of ['aa', 'cb'] as SourceKey[]) {
    const { sw, cw } = blockW(l, k);
    blocks[k] = { score: cx, cost: cx + sw + 3, end: cx + sw + 3 + cw };
    cx = blocks[k].end + SEP.length;
    seps.push(blocks[k].end + 1);
  }
  if (!l.reasonW) seps.pop();
  return { rank, dot, name, value, blocks, seps, reason: cx };
}

export function drawTableHeader(s: Screen, x: number, y: number, l: TableLayout, t: Theme) {
  const c = cols(l, x);
  const h: Style = { fg: t.muted, bold: true };
  s.textR(c.rank + 3, y, '#', h);
  s.text(c.name, y, 'Model', h);
  s.textR(c.value + 5, y, 'Value', h);
  for (const k of ['aa', 'cb'] as SourceKey[]) {
    s.text(c.blocks[k].score, y, HEAD[l.density][k][0], h);
    s.text(c.blocks[k].cost, y, HEAD[l.density][k][1], h);
  }
  if (l.reasonW) s.text(c.reason, y, 'Why not', h);
  for (const sx of c.seps) s.put(sx, y, '│', { fg: t.border });
}

export function drawTableRow(s: Screen, x: number, y: number, w: number, row: TableRow, l: TableLayout, t: Theme, selected: boolean) {
  const top = row.rank !== null && row.rank <= 3;
  const bg = selected ? t.selRow : row.rank === 1 ? t.row1 : top ? t.row23 : row.kind === 'baseline' ? t.rowBase : undefined;
  if (bg) s.fill(x, y, w, 1, { bg });
  const c = cols(l, x);
  const other = row.kind === 'other';
  const rk = row.rank !== null ? ordinal(row.rank) : row.kind === 'baseline' ? 'you' : '';
  s.textR(c.rank + 3, y, rk, { fg: top ? t.accent : row.kind === 'baseline' ? t.vendor.A : t.muted, bold: top || row.kind === 'baseline' });
  s.put(c.dot, y, '●', { fg: other ? t.faint : t.vendor[row.model.vendor] });
  const name = l.density === 'compact' ? shortName(row.model.name) : row.model.name;
  s.text(c.name, y, name, { fg: other ? t.faint : t.fg, bold: top || row.kind === 'baseline', underline: selected }, l.nameW);
  s.textR(c.value + 5, y, row.value !== null ? value1(row.value) : '', { fg: t.accent, bold: true });
  for (const k of ['aa', 'cb'] as SourceKey[]) {
    const b = c.blocks[k], a = l.sc[k], cw = l.cost[k];
    const sp = scoreParts(row, k, l.dec), cp = costParts(row, k);
    if (!sp || !cp) { s.text(b.score, y, '—', { fg: t.faint }); continue; }
    const ink = (good: boolean, bad: boolean) => (other ? t.faint : good ? t.good : bad ? t.bad : t.muted);
    // score: delta | from → to
    const d = row.deltas[k];
    const xd = b.score + a.d, xf = xd + l.gap + a.f, xt = xf + 3 + a.t;
    if (sp.d) s.textR(xd, y, sp.d, { fg: ink(!!d && d.pts > 0, !!d && d.pts < 0), bold: !other });
    if (sp.f) { s.textR(xf, y, sp.f, { fg: other ? t.faint : t.muted }); s.put(xf + 1, y, '→', { fg: t.faint }); }
    s.textR(xt, y, sp.t, { fg: other ? t.faint : t.fg, bold: row.kind === 'baseline' });
    // cost: pct | [from →] to
    const xp = b.cost + cw.p;
    if (cp.p) s.textR(xp, y, cp.p, { fg: ink(!!d && Math.round(d.costPct) <= 0, !!d && Math.round(d.costPct) > 0), bold: !other });
    if (l.density === 'full') {
      const xcf = xp + l.gap + cw.f, xct = xcf + 3 + cw.t;
      if (cp.f) { s.textR(xcf, y, cp.f, { fg: other ? t.faint : t.muted }); s.put(xcf + 1, y, '→', { fg: t.faint }); }
      s.textR(xct, y, cp.t, { fg: other ? t.faint : t.fg, bold: row.kind === 'baseline' });
    } else s.textR(xp + l.gap + cw.t, y, cp.t, { fg: other ? t.faint : t.fg, bold: row.kind === 'baseline' });
  }
  if (l.reasonW && other) s.text(c.reason, y, row.note, { fg: t.muted }, l.reasonW);
  for (const sx of c.seps) s.put(sx, y, '│', { fg: t.border });
  if (selected) s.put(x, y, '▸', { fg: t.accent, bold: true });
}

export interface TableCtx {
  showAll: boolean;
  scroll: number;
  selected: string | null;
  focused: boolean;
  dec: Dec;
  onRow?: (name: string) => void;
  onScroll?: (d: number) => void;
  onToggleAll?: () => void;
}

/** Table inside a box. Returns the rows and how many fit. */
export function drawTable(s: Screen, x: number, y: number, w: number, h: number, r: RankResult, t: Theme, o: TableCtx): { rows: TableRow[]; visible: number } {
  const rows = tableRows(r, o.showAll);
  s.box(x, y, w, h, { fg: o.focused ? t.accent : t.border }, `Ranking · ${r.ranked.length} beat yours`, { fg: o.focused ? t.accent : t.fg, bold: true });
  const ix = x + 1, iw = w - 2;
  const l = layoutTable(rows, iw, o.dec, o.showAll);
  drawTableHeader(s, ix, y + 1, l, t);
  const visible = Math.max(0, h - 3);
  // the baseline row is pinned under the header
  const [base, ...rest] = rows;
  drawTableRow(s, ix, y + 2, iw, base, l, t, false);
  const vis = Math.max(0, visible - 1);
  rest.slice(o.scroll, o.scroll + vis).forEach((row, i) => {
    const yy = y + 3 + i;
    drawTableRow(s, ix, yy, iw, row, l, t, o.selected === row.model.name);
    if (o.onRow) s.region({ x: ix, y: yy, w: iw, h: 1, id: `row:${row.model.name}`, click: () => o.onRow!(row.model.name) });
  });
  if (o.onScroll) s.region({ x, y: y + 1, w, h: h - 1, id: 'table', wheel: (ev) => o.onScroll!((ev.dir ?? 1) * 3) });
  // bottom border: toggle + position
  const n = r.unranked.length - 1;
  const lab = o.showAll ? ` x hide ${n} non-qualifying ` : ` x show ${n} non-qualifying `;
  s.text(x + 2, y + h - 1, lab, o.showAll ? { fg: t.selFg, bg: t.selBg, bold: true } : { fg: t.muted });
  if (o.onToggleAll) s.region({ x: x + 2, y: y + h - 1, w: len(lab), h: 1, id: 'toggle-all', click: () => o.onToggleAll!() });
  if (rest.length > vis) s.textR(x + w - 2, y + h - 1, ` ${o.scroll + 1}–${Math.min(rest.length, o.scroll + vis)} of ${rest.length} `, { fg: t.muted });
  return { rows, visible: vis };
}

/** Plain table for one-shot output (no box, all rows). Returns height. */
export function drawTablePlain(s: Screen, x: number, y: number, w: number, r: RankResult, t: Theme, showAll: boolean, dec: Dec): number {
  const rows = tableRows(r, showAll);
  const l = layoutTable(rows, w, dec, showAll);
  drawTableHeader(s, x, y, l, t);
  rows.forEach((row, i) => drawTableRow(s, x, y + 1 + i, l.total, row, l, t, false));
  return rows.length + 1;
}

export const tableHeight = (r: RankResult, showAll: boolean) => tableRows(r, showAll).length + 1;
