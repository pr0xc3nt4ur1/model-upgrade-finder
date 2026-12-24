import { chartPoint, inScope, overCap, shownChart, type ChartKey, type RankResult } from '../core/rank.ts';
import { shortName } from '../core/format.ts';
import type { ModelRow } from '../data/types.ts';
import type { MouseEv, Screen, Style } from './screen.ts';
import type { Theme } from './theme.ts';

/** Visible window: x in log10(USD per task), y in score units. */
export interface View { x0: number; x1: number; y0: number; y1: number }

export const FULL: Record<ChartKey, View> = {
  aa: { x0: Math.log10(0.03), x1: Math.log10(40), y0: 15, y1: 70 },
  cb: { x0: Math.log10(0.03), x1: Math.log10(40), y0: 25, y1: 72 },
  // blend: x = log10(cost as a multiple of yours), y = capability change in %
  blend: { x0: Math.log10(0.005), x1: Math.log10(500), y0: -100, y1: 1000 },
};
const BLEND_TICKS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 11, 21, 51, 101];
const changeLabel = (p: number) => (Math.round(p) === 0 ? 'same' : `${p > 0 ? '+' : '−'}${Math.round(Math.abs(p))}%`);
const TICKS = [0.01, 0.02, 0.03, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2, 3, 5, 10, 20, 30, 40];

const clampView = (v: View, F: View): View => {
  const w = Math.min(Math.max(v.x1 - v.x0, 0.08), F.x1 - F.x0), h = Math.min(Math.max(v.y1 - v.y0, 3), F.y1 - F.y0);
  const x0 = Math.min(Math.max(v.x0, F.x0), F.x1 - w), y0 = Math.min(Math.max(v.y0, F.y0), F.y1 - h);
  return { x0, x1: x0 + w, y0, y1: y0 + h };
};

/** Zoom by factor f (<1 = in) around the view centre (fx, fy in 0..1). Same limits as the mockup. */
export function zoom(v: View, k: ChartKey, f: number, fx = 0.5, fy = 0.5): View {
  const cx = v.x0 + (v.x1 - v.x0) * fx, cy = v.y0 + (v.y1 - v.y0) * fy;
  const w = (v.x1 - v.x0) * f, h = (v.y1 - v.y0) * f;
  return clampView({ x0: cx - w * fx, x1: cx - w * fx + w, y0: cy - h * fy, y1: cy - h * fy + h }, FULL[k]);
}

/** Pan by a fraction of the visible span (dx right, dy up). */
export function pan(v: View, k: ChartKey, dx: number, dy: number): View {
  const w = v.x1 - v.x0, h = v.y1 - v.y0;
  return clampView({ x0: v.x0 + dx * w, x1: v.x1 + dx * w, y0: v.y0 + dy * h, y1: v.y1 + dy * h }, FULL[k]);
}

/** Fit the baseline plus the top 6. */
export function fit(r: RankResult, k: ChartKey): View | null {
  const F = FULL[k];
  const at = (m: ModelRow) => chartPoint(m, k, r.baseline, r.options.aaWeight);
  const set = [r.baseline, ...r.ranked.slice(0, 6).map((e) => e.model)].filter((m) => at(m));
  if (set.length < 2) return null;
  const lx = set.map((m) => Math.log10(at(m)!.cost)), ly = set.map((m) => at(m)!.score);
  return clampView({ x0: Math.min(...lx) - 0.15, x1: Math.max(...lx) + 0.15, y0: Math.min(...ly) - 4, y1: Math.max(...ly) + 4 }, F);
}

/** The starting view: every model shown (your vendors plus your own), with a little margin, so no empty band. */
export function homeView(models: ModelRow[], r: RankResult, k: ChartKey): View {
  const F = FULL[k];
  const at = (m: ModelRow) => chartPoint(m, k, r.baseline, r.options.aaWeight);
  const set = models.filter((m) => at(m) && (m.name === r.baseline.name || inScope(r.options.scope, m.vendor)));
  // the blend has no sensible fixed window, so fall back to one around your model
  if (set.length < 2) return k === 'blend' ? { x0: -1, x1: 1, y0: -50, y1: 50 } : F;
  const lx = set.map((m) => Math.log10(at(m)!.cost)), ly = set.map((m) => at(m)!.score);
  const x0 = Math.max(F.x0, Math.min(...lx) - 0.12), x1 = Math.min(F.x1, Math.max(...lx) + 0.12);
  const y0 = Math.max(F.y0, Math.floor((Math.min(...ly) - 3) / 5) * 5), y1 = Math.min(F.y1, Math.ceil((Math.max(...ly) + 3) / 5) * 5);
  return clampView({ x0, x1, y0, y1 }, F);
}

export function zoomFactor(v: View, k: ChartKey): number {
  const F = FULL[k];
  return (F.x1 - F.x0) / (v.x1 - v.x0);
}

export interface ChartCtx {
  selected?: string | null;
  onSource?: (k: ChartKey) => void;
  /** f < 1 zooms in; fx, fy = pointer position as a fraction of the plot (0..1, y from the top). */
  onZoom?: (f: number, fx: number, fy: number) => void;
  onFit?: () => void;
  onReset?: () => void;
  onPress?: (ev: MouseEv, plot: { pw: number; ph: number }) => void;
  onPoint?: (name: string | null) => void;
}

export function drawChart(
  s: Screen, x: number, y: number, w: number, h: number,
  models: ModelRow[], r: RankResult, chart: ChartKey, view: View | null, t: Theme, focused: boolean, c: ChartCtx = {},
) {
  const k = shownChart(chart, r.baseline);
  const V = view ?? homeView(models, r, k);
  const at = (m: ModelRow) => chartPoint(m, k, r.baseline, r.options.aaWeight);
  // short title on a narrow chart so the source tabs always fit in the top border
  const tabsW = ' AA '.length + 1 + ' Cursor '.length + 1 + ' Blend '.length;
  const long = { aa: 'AA Intelligence vs $/task', cb: 'CursorBench vs $/task', blend: 'Blend: change vs yours' }[k];
  const short = { aa: 'AA vs $/task', cb: 'Cursor vs $/task', blend: 'Blend vs yours' }[k];
  const title = long.length + tabsW + 7 <= w - 2 ? long : short;
  s.box(x, y, w, h, { fg: focused ? t.accent : t.border }, title, { fg: focused ? t.accent : t.fg, bold: true });
  // source tabs in the top border (right), zoom buttons in the bottom border (right)
  const tab = (label: string, on: boolean): Style => (on ? { fg: t.selFg, bg: t.selBg, bold: true } : { fg: t.muted });
  const btn = (bx: number, by: number, label: string, st: Style, click?: () => void) => {
    const txt = `[${label}]`;
    s.text(bx, by, txt, st);
    if (click) s.region({ x: bx, y: by, w: txt.length, h: 1, id: `chart:${label}`, click });
    return bx + txt.length + 1;
  };
  let tx = x + w - 2 - tabsW;
  if (tx > x + 2 + title.length + 3) {
    const t3 = ' Blend ', t1 = ' AA ', t2 = ' Cursor ';
    s.text(tx, y, t3, tab(t3, k === 'blend'));
    if (c.onSource) s.region({ x: tx, y, w: t3.length, h: 1, id: 'chart:tab-blend', click: () => c.onSource!('blend') });
    tx += t3.length + 1;
    s.text(tx, y, t1, tab(t1, k === 'aa'));
    if (c.onSource) s.region({ x: tx, y, w: t1.length, h: 1, id: 'chart:tab-aa', click: () => c.onSource!('aa') });
    tx += t1.length + 1;
    s.text(tx, y, t2, tab(t2, k === 'cb'));
    if (c.onSource) s.region({ x: tx, y, w: t2.length, h: 1, id: 'chart:tab-cb', click: () => c.onSource!('cb') });
  }
  const bw = '[+] [−] [fit] [reset]'.length;
  if (w > bw + 18) {
    let bx = x + w - 2 - bw;
    const st = { fg: t.accent, bold: true };
    bx = btn(bx, y + h - 1, '+', st, c.onZoom && (() => c.onZoom!(0.6, 0.5, 0.5)));
    bx = btn(bx, y + h - 1, '−', st, c.onZoom && (() => c.onZoom!(1 / 0.6, 0.5, 0.5)));
    bx = btn(bx, y + h - 1, 'fit', st, c.onFit);
    btn(bx, y + h - 1, 'reset', st, c.onReset);
  }

  const ix = x + 1, iy = y + 1, iw = w - 2, ih = h - 2;
  const yl = k === 'blend' ? 6 : 4; // y label width
  const px0 = ix + yl + 1, pw = iw - yl - 2, py0 = iy, ph = ih - 3;
  if (pw < 10 || ph < 4) return;
  const pts: { name: string; cx: number; cy: number }[] = [];
  s.region({
    x: px0, y: py0, w: pw, h: ph, id: 'chart:plot',
    click: (ev) => {
      const px = ev.x - px0, py = ev.y - py0;
      const hit = pts.filter((p) => Math.abs(p.cx - px) <= 1 && p.cy === py).sort((a, b) => Math.abs(a.cx - px) - Math.abs(b.cx - px))[0];
      if (hit && c.onPoint) c.onPoint(hit.name);
      else c.onPress?.(ev, { pw, ph });
    },
    wheel: (ev) => c.onZoom?.((ev.dir ?? 1) < 0 ? 0.8 : 1.25, (ev.x - px0) / Math.max(1, pw - 1), (ev.y - py0) / Math.max(1, ph - 1)),
  });
  const X = (c: number) => Math.round(((Math.log10(c) - V.x0) / (V.x1 - V.x0)) * (pw - 1));
  const Y = (v: number) => Math.round(((V.y1 - v) / (V.y1 - V.y0)) * (ph - 1));
  const inside = (cx: number, cy: number) => cx >= 0 && cx < pw && cy >= 0 && cy < ph;
  const occupied = new Set<string>();
  const plot = (cx: number, cy: number, ch: string, st: Style, force = false) => {
    if (!inside(cx, cy)) return false;
    const key = `${cx},${cy}`;
    if (occupied.has(key) && !force) return false;
    occupied.add(key);
    s.put(px0 + cx, py0 + cy, ch, st);
    return true;
  };

  // axes
  for (let j = 0; j < ph; j++) s.put(px0 - 1, py0 + j, '│', { fg: t.border });
  s.put(px0 - 1, py0 + ph, '└', { fg: t.border });
  for (let i = 0; i < pw; i++) s.put(px0 + i, py0 + ph, '─', { fg: t.border });
  const span = V.y1 - V.y0;
  const step = k === 'blend' ? [2, 5, 10, 25, 50, 100, 200, 500].find((n) => span / n <= 7) ?? 500 : span > 30 ? 10 : span > 12 ? 5 : 2;
  for (let v = Math.ceil(V.y0 / step) * step; v <= V.y1 + 1e-9; v += step) {
    const cy = Y(v);
    if (cy < 0 || cy >= ph) continue;
    s.textR(px0 - 1, py0 + cy, k === 'aa' ? String(v) : k === 'blend' ? changeLabel(v) : `${v}%`, { fg: t.faint });
    s.put(px0 - 1, py0 + cy, '┤', { fg: t.border });
  }
  let lastEnd = -2;
  for (const c of k === 'blend' ? BLEND_TICKS : TICKS) {
    const lc = Math.log10(c);
    if (lc < V.x0 - 1e-9 || lc > V.x1 + 1e-9) continue;
    const cx = X(c), lab = k === 'blend' ? changeLabel((c - 1) * 100) : `$${c}`;
    const start = Math.min(Math.max(cx - Math.floor(lab.length / 2), 0), pw - lab.length);
    if (start <= lastEnd + 1) continue;
    s.put(px0 + cx, py0 + ph, '┬', { fg: t.border });
    s.text(px0 + start, py0 + ph + 1, lab, { fg: t.faint });
    lastEnd = start + lab.length;
  }
  const xName = k === 'blend' ? (iw > 60 ? 'cost vs yours →    ' : 'cost →      ') : iw > 60 ? 'log cost per task →' : 'log $/task →';
  s.text(ix + 1, iy + ih - 1, xName, { fg: t.faint });

  const b = at(r.baseline);
  // Cost cap column (dashed). Ranking by both, the cap is on the blended cost, so only the blend tab has a line;
  // ranking by one benchmark, only its own tab does.
  const both = r.effectiveRank === 'both';
  const cap = k === 'blend' ? (both && r.options.cap !== 'any' ? 1 + r.options.cap / 100 : null) : both ? null : r.caps[k];
  if (b && cap !== null && cap !== Infinity) {
    const cx = X(cap);
    if (cx >= 0 && cx < pw) {
      for (let j = 0; j < ph; j++) if (j % 2 === 0) s.put(px0 + cx, py0 + j, '┆', { fg: t.accent, dim: true });
      s.text(Math.min(px0 + cx + 1, px0 + pw - 4), py0, 'cap', { fg: t.accent });
    }
  }

  const rankOf = new Map(r.ranked.map((e) => [e.model.name, e.rank]));
  const tooDear = (m: ModelRow) => !!b && overCap(m, r, k === 'blend' ? (r.effectiveRank === 'cb' ? 'cb' : 'aa') : k);
  const shown = models.filter((m) => at(m) && m.name !== r.baseline.name && inScope(r.options.scope, m.vendor));

  // baseline and ranks 1-3 first (they win collisions), then everything else
  const top = r.ranked.slice(0, 3).filter((e) => at(e.model));
  if (b) {
    const bx = X(b.cost), by = Y(b.score);
    pts.push({ name: r.baseline.name, cx: bx, cy: by });
    if (plot(bx, by, '◆', { fg: t.accent, bold: true }, true)) {
      // click "You" (or the ◆) to show which model you are on; click again to hide it
      const lab = c.selected === r.baseline.name ? ` You: ${shortName(r.baseline.name)} ` : 'You';
      const lx = bx + 2 + lab.length <= pw ? bx + 2 : Math.max(0, bx - 1 - lab.length);
      if (lx === bx + 2) { s.put(px0 + bx + 1, py0 + by, ' ', {}); occupied.add(`${bx + 1},${by}`); }
      s.text(px0 + lx, py0 + by, lab, { fg: t.accentOn, bg: t.accentBg, bold: true });
      for (let i = 0; i < lab.length; i++) occupied.add(`${lx + i},${by}`);
      const toggle = () => c.onPoint?.(c.selected === r.baseline.name ? null : r.baseline.name);
      s.region({ x: px0 + Math.min(bx, lx) - 1, y: py0 + by, w: Math.abs(lx - bx) + lab.length + 2, h: 1, id: 'you', click: toggle });
    }
  }
  const sel = c.selected ? models.find((m) => m.name === c.selected && at(m) && m.name !== r.baseline.name) : undefined;
  if (sel) {
    const sx = X(at(sel)!.cost), sy = Y(at(sel)!.score), rk = rankOf.get(sel.name);
    plot(sx, sy, rk && rk <= 3 ? String(rk) : '◉', { fg: t.selFg, bg: t.selBg, bold: true }, true);
    const lab = ` ${shortName(sel.name)} `;
    const lx = sx + 2 + lab.length <= pw ? sx + 2 : sx - 1 - lab.length;
    if (inside(sx, sy)) {
      if (lx === sx + 2 && inside(sx + 1, sy)) { s.put(px0 + sx + 1, py0 + sy, ' ', {}); occupied.add(`${sx + 1},${sy}`); }
      s.text(px0 + Math.max(0, lx), py0 + sy, lab, { fg: t.selFg, bg: t.selBg, bold: true });
      for (let i = 0; i < lab.length; i++) occupied.add(`${lx + i},${sy}`);
    }
  }
  for (const e of top) plot(X(at(e.model)!.cost), Y(at(e.model)!.score), String(e.rank), { fg: t.accentOn, bg: t.accentBg, bold: true }, true);
  // best pick per vendor: the arrow targets; ranks 4+ get a badge in the vendor colour so the arrow lands on a marked point
  const bests = (['A', 'O'] as const).map((v) => r.ranked.find((e) => e.model.vendor === v && at(e.model))).filter((e) => !!e);
  for (const e of bests) {
    if (e.rank > 3) plot(X(at(e.model)!.cost), Y(at(e.model)!.score), e.rank < 10 ? String(e.rank) : '★', { fg: '#111318', bg: t.vendor[e.model.vendor], bold: true }, true);
  }
  for (const m of shown) pts.push({ name: m.name, cx: X(at(m)!.cost), cy: Y(at(m)!.score) });
  const rest = shown.filter((m) => !(rankOf.get(m.name)! <= 3));
  for (const m of rest) {
    const over = tooDear(m);
    plot(X(at(m)!.cost), Y(at(m)!.score), over ? '○' : '●', { fg: over ? t.faint : t.vendor[m.vendor] });
  }
  // labels for ranked/visible points when there is room
  const visible = rest.filter((m) => inside(X(at(m)!.cost), Y(at(m)!.score)));
  if (visible.length <= Math.max(8, Math.floor((pw * ph) / 90))) {
    for (const m of [...top.map((e) => e.model), ...bests.map((e) => e.model).filter((m) => !top.some((e) => e.model === m)), ...visible]) {
      const cx = X(at(m)!.cost) + 2, cy = Y(at(m)!.score), lab = shortName(m.name);
      // only label points that are in view, and keep the label inside the plot
      if (!inside(cx - 2, cy) || cx + lab.length > pw) continue;
      let free = true;
      for (let i = -1; i <= lab.length; i++) if (occupied.has(`${cx + i},${cy}`)) free = false;
      if (!free) continue;
      for (let i = 0; i < lab.length; i++) occupied.add(`${cx + i},${cy}`);
      s.text(px0 + cx, py0 + cy, lab, { fg: rankOf.has(m.name) ? t.muted : t.faint });
    }
  }
  // Arrowheads: one per vendor's best pick, next to it on the side facing you, pointing straight at it.
  // Cells are ~twice as tall as wide, so a diagonal glyph sits 2 columns and 1 row away to aim at 45°.
  if (b) {
    const bx = X(b.cost), by = Y(b.score);
    const DIRS: [number, number, string][] = [[1, 0, '→'], [1, -1, '↗'], [0, -1, '↑'], [-1, -1, '↖'], [-1, 0, '←'], [-1, 1, '↙'], [0, 1, '↓'], [1, 1, '↘']];
    for (const e of bests) {
      const ex = X(at(e.model)!.cost), ey = Y(at(e.model)!.score);
      if (!inside(ex, ey) || Math.max(Math.abs(ex - bx), Math.abs(ey - by)) < 2) continue;
      // direction of travel you → pick, measured on screen (rows count double)
      const ang = Math.atan2(-(ey - by) * 2, ex - bx);
      // try directions nearest the true one first (at most one step, 45°, off); the arrow needs an empty cell with empty cells
      // on both sides, so it never reads as part of another marker. No such cell: no arrow, rather than a crowded one.
      const err = (i: number) => { const d = Math.abs(ang - i * (Math.PI / 4)) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
      const cands = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => err(i) <= Math.PI / 4 + 0.2).sort((p, q) => err(p) - err(q)).map((i) => {
        const [dx, dy, glyph] = DIRS[i];
        return { hx: ex - dx * 2, hy: ey - dy, glyph }; // one blank column so the arrow never fuses with the badge
      });
      const free = (x: number, y: number) => inside(x, y) && !occupied.has(`${x},${y}`);
      const clear = (c: { hx: number; hy: number }) =>
        [c.hx - 1, c.hx + 1].every((nx) => (nx === ex && c.hy === ey) || !occupied.has(`${nx},${c.hy}`));
      const pick = cands.find((c) => free(c.hx, c.hy) && clear(c));
      if (pick) plot(pick.hx, pick.hy, pick.glyph, { fg: t.vendor[e.model.vendor], bold: true });
    }
  }
  // legend
  let lx = ix + (iw > 60 ? 22 : 15);
  const leg = (ch: string, st: Style, label: string) => {
    if (lx + label.length + 2 > ix + iw) return;
    lx = s.text(lx, iy + ih - 1, ch, st);
    lx = s.text(lx, iy + ih - 1, ` ${label}`, { fg: t.faint }) + 2;
  };
  if (iw > 60) {
    leg('●', { fg: t.vendor.A }, 'Anthropic'); leg('●', { fg: t.vendor.O }, 'OpenAI'); leg('↑', { fg: t.muted, bold: true }, 'best per vendor'); leg('○', { fg: t.faint }, 'over cap'); leg('●', { fg: t.vendor.X }, 'other');
  } else if (iw > 40) {
    leg('●', { fg: t.vendor.A }, 'A'); leg('●', { fg: t.vendor.O }, 'O'); leg('↑', { fg: t.muted, bold: true }, 'best'); leg('○', { fg: t.faint }, 'over cap'); leg('●', { fg: t.vendor.X }, 'other');
  }
  const H0 = homeView(models, r, k), z = (H0.x1 - H0.x0) / (V.x1 - V.x0); // relative to the starting view
  if (z > 1.05) s.text(x + 2, y + h - 1, ` zoom ${z.toFixed(1)}× `, { fg: t.muted });
}
