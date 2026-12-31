import { tagField } from '../lib/tags.ts';
import type { ChartKey, Entry, ModelRow, RankResult, Unranked } from '../lib/core.ts';
import { chartPoint, delta, inScope, overCap, pct, shownChart, shortName } from '../lib/core.ts';
import type { UiState } from '../lib/state.ts';
import { FIRST_LABS, labColor, labOf, matches, terms } from '../lib/labs.ts';
import { $, ACC, esc, fmtScore, reasonText, usd, VENDOR_COLOR } from '../lib/ui.ts';

/** x in log10(cost), y in score. */
interface View {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const M = { l: 54, r: 18, t: 14, b: 50 };
const TICKS = [0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 7.5, 10, 15, 20, 30, 40, 50, 75, 100];
// The blend plots cost as a multiple of yours; its ticks read as a % change.
const BLEND_TICKS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 11, 21, 51, 101];
const changeLabel = (p: number) => (Math.round(p) === 0 ? 'same' : pct(p));
type Point = { score: number; cost: number };
const MIN_W = 0.08;
const MIN_H = 3;
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

function fullView(points: (Point | null)[], k: ChartKey): View {
  const rs = points.filter((r) => r !== null);
  if (!rs.length) return k === 'blend' ? { x0: -1, x1: 1, y0: -50, y1: 50 } : { x0: -1.5, x1: 1.6, y0: 0, y1: 100 };
  const lx = rs.map((r) => Math.log10(r!.cost));
  const ys = rs.map((r) => r!.score);
  return {
    x0: Math.min(...lx) - 0.2,
    x1: Math.max(...lx) + 0.2,
    y0: Math.max(k === 'blend' ? -100 : 0, Math.floor((Math.min(...ys) - 4) / 5) * 5),
    y1: Math.ceil((Math.max(...ys) + 4) / 5) * 5,
  };
}

function clampView(v: View, F: View): View {
  const w = clamp(v.x1 - v.x0, MIN_W, F.x1 - F.x0);
  const h = clamp(v.y1 - v.y0, MIN_H, F.y1 - F.y0);
  const x0 = clamp(v.x0, F.x0, F.x1 - w);
  const y0 = clamp(v.y0, F.y0, F.y1 - h);
  return { x0, x1: x0 + w, y0, y1: y0 + h };
}

const FS_ICON = (on: boolean) =>
  `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="${
    on ? 'M5 1v4H1M9 1v4h4M5 13V9H1M9 13V9h4' : 'M1 5V1h4M13 5V1H9M1 9v4h4M13 9v4H9'
  }"/></svg>`;

/** chartPoint, plus: on the Blend, a model with one benchmark is placed by that one and marked `only`. */
export function plotPoint(m: ModelRow, k: UiState['chart'], base: ModelRow, aaWeight: number): { score: number; cost: number; only?: 'aa' | 'cb' } | null {
  const p = chartPoint(m, k, base, aaWeight);
  if (p || k !== 'blend') return p;
  for (const only of ['aa', 'cb'] as const) {
    const d = delta(m, base, only);
    if (d) return { score: d.gainPct, cost: 1 + d.costPct / 100, only };
  }
  return null;
}

export class ChartView {
  private frame = $<HTMLDivElement>('#chart-frame');
  private box = $<HTMLDivElement>('#chart-box');
  private svg = $<SVGSVGElement>('#chart');
  private tip = $<HTMLDivElement>('#chart-tip');
  private note = $<HTMLDivElement>('#chart-note');
  private fsBtn = $<HTMLButtonElement>('#fullscreen');
  private capLegend = $<HTMLElement>('#cap-legend');

  private models: ModelRow[] = [];
  private result: RankResult | null = null;
  private s: UiState | null = null;
  private key = '';
  private view: View | null = null;
  private F: View = { x0: 0, x1: 1, y0: 0, y1: 1 };
  private W = 800;
  private H = 420;
  private boxH = 420;
  private fakeFs = false;
  private drag: { px: number; py: number; v: View } | null = null;
  private hoverName: string | null = null;
  private query = '';
  private zoomedToMatches = false;
  private moreLabs = false;
  private labsHtml = '';
  private labChoice = new Map<string, boolean>();
  private scope = '';

  /** A chip click wins; otherwise the vendor buttons above the top 3 decide, as they do today. */
  private labOn(m: ModelRow) {
    return this.labChoice.get(labOf(m)) ?? inScope(this.s!.scope, m.vendor);
  }

  /** A search also reveals matches the vendor scope hides, but never a lab you switched off yourself. */
  private onChart(m: ModelRow, t: string[][]) {
    return this.labOn(m) || (t.length > 0 && !this.labChoice.has(labOf(m)) && matches(`${m.name} ${labOf(m)}`, t));
  }

  private renderLabs() {
    const by = new Map<string, ModelRow[]>();
    for (const m of this.models) if (m.aa || m.cb) by.set(labOf(m), [...(by.get(labOf(m)) ?? []), m]);
    const dots = (l: string) => by.get(l)!.filter((m) => this.at(m)).length;
    const rest = [...by.keys()].filter((l) => !FIRST_LABS.includes(l)).sort((a, b) => by.get(b)!.length - by.get(a)!.length);
    const show = [...FIRST_LABS.filter((l) => by.has(l)), ...(this.moreLabs ? rest : [])];
    const html = show.map((l) => {
      const on = this.labOn(by.get(l)![0]);
      return `<button type="button" class="lab${on ? '' : ' off'}" style="--c:${labColor(by.get(l)![0])}" data-lab="${esc(l)}" aria-pressed="${on}" title="Click to show or hide. Shift-click to show only this lab."><i></i>${esc(l)} <small>${dots(l)}</small></button>`;
    }).join('');
    const next = html
      + `<button type="button" class="lab-link" data-labs="more">${this.moreLabs ? 'Fewer labs ▴' : `+${rest.length} more labs ▾`}</button>`
      + `<button type="button" class="lab-link" data-labs="all">Show all labs</button>`;
    // Rebuilding unchanged chips on every refresh would swallow a click that is in progress.
    if (next !== this.labsHtml) $('#labs').innerHTML = this.labsHtml = next;
  }

  private onLab(e: MouseEvent) {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (!b) return;
    const all = [...new Set(this.models.map(labOf))];
    if (b.dataset.labs === 'more') this.moreLabs = !this.moreLabs;
    else if (b.dataset.labs === 'all') {
      all.forEach((l) => this.labChoice.set(l, true));
      this.moreLabs = true;
    }
    else if (e.shiftKey) all.forEach((l) => this.labChoice.set(l, l === b.dataset.lab));
    else this.labChoice.set(b.dataset.lab!, b.getAttribute('aria-pressed') !== 'true');
    this.renderLabs();
    this.draw();
  }

  private zoomToMatches() {
    if (this.zoomedToMatches) {
      this.view = null;
    } else {
      const t = terms(this.query);
      const set = [this.result!.baseline, ...this.models.filter((m) => this.onChart(m, t) && matches(`${m.name} ${labOf(m)}`, t))].filter((m) => this.at(m));
      const lx = set.map((m) => Math.log10(this.at(m)!.cost)), ly = set.map((m) => this.at(m)!.score);
      this.view = clampView({ x0: Math.min(...lx) - 0.15, x1: Math.max(...lx) + 0.15, y0: Math.min(...ly) - 8, y1: Math.max(...ly) + 8 }, this.F);
    }
    this.zoomedToMatches = !this.zoomedToMatches;
    this.draw();
  }

  constructor() {
    new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      const h = Math.round(e.contentRect.height);
      if (w !== this.W || (this.big && h !== this.boxH)) {
        this.W = w;
        this.boxH = h;
        this.draw();
      }
    }).observe(this.box);

    this.svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { fx, fy } = this.frac(e.clientX, e.clientY);
      this.zoomAt(e.deltaY < 0 ? 0.8 : 1.25, fx, fy);
    }, { passive: false });

    this.svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.svg.setPointerCapture(e.pointerId);
      this.drag = { px: e.clientX, py: e.clientY, v: this.cur() };
      this.svg.classList.replace('grab', 'grabbing');
      this.hideTip();
    });
    this.svg.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d) return;
      const pw = this.pw(), ph = this.ph();
      const w = d.v.x1 - d.v.x0, h = d.v.y1 - d.v.y0;
      const x0 = d.v.x0 - ((e.clientX - d.px) / pw) * w;
      const y0 = d.v.y0 + ((e.clientY - d.py) / ph) * h;
      this.view = clampView({ x0, x1: x0 + w, y0, y1: y0 + h }, this.F);
      this.draw();
    });
    const up = () => {
      this.drag = null;
      this.svg.classList.replace('grabbing', 'grab');
    };
    this.svg.addEventListener('pointerup', up);
    this.svg.addEventListener('pointercancel', up);
    this.svg.addEventListener('dblclick', (e) => {
      const { fx, fy } = this.frac(e.clientX, e.clientY);
      this.zoomAt(0.6, fx, fy);
    });

    // Hover tooltips (delegated: marks carry data-name).
    this.svg.addEventListener('pointerover', (e) => {
      if (this.drag) return;
      const g = (e.target as Element).closest('[data-name]');
      if (g) this.showTip(g.getAttribute('data-name')!);
    });
    this.svg.addEventListener('pointerout', (e) => {
      const to = (e.relatedTarget as Element | null)?.closest?.('[data-name]');
      if (!to) this.hideTip();
    });

    $('#zoom-in').addEventListener('click', () => this.zoomAt(0.6, 0.5, 0.5));
    $('#zoom-out').addEventListener('click', () => this.zoomAt(1 / 0.6, 0.5, 0.5));
    $('#fit').addEventListener('click', () => this.fit());
    $('#show-all').addEventListener('click', () => {
      this.view = null;
      this.draw();
    });
    this.fsBtn.addEventListener('click', () => void this.toggleFs());
    document.addEventListener('fullscreenchange', () => this.onFsChange());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.fakeFs) {
        this.fakeFs = false;
        this.onFsChange();
      }
    });
    this.syncFsButton();

    $('#labs').addEventListener('click', (e) => this.onLab(e as MouseEvent));
    const query = tagField($<HTMLInputElement>('#chart-q'), () => {
      this.query = query();
      if (this.zoomedToMatches) this.view = null;
      this.zoomedToMatches = false;
      this.draw();
    });
    $('#chart-zm').addEventListener('click', () => this.zoomToMatches());
  }

  update(models: ModelRow[], result: RankResult, ui: UiState) {
    const s = { ...ui, chart: shownChart(ui.chart, result.baseline) };
    // the blend's points move with the AA vs CursorBench weight, so its window does too
    const weight = s.chart === 'blend' ? result.options.aaWeight : '';
    const key = `${s.chart}|${result.baseline.name}|${models.length}|${weight}`;
    if (key !== this.key) {
      this.key = key;
      this.view = null;
      this.F = fullView(models.map((m) => plotPoint(m, s.chart, result.baseline, result.options.aaWeight)), s.chart);
    }
    this.models = models;
    this.result = result;
    this.s = s;
    if (this.scope !== s.scope) this.labChoice.clear();
    this.scope = s.scope;
    this.renderLabs();
    this.draw();
  }

  /** Where a model sits on the current chart (null = it has no data there). */
  private at(m: ModelRow) {
    return plotPoint(m, this.s!.chart, this.result!.baseline, this.result!.options.aaWeight);
  }

  private get big() {
    return this.fakeFs || document.fullscreenElement === this.frame;
  }
  private pw = () => this.W - M.l - M.r;
  private ph = () => this.H - M.t - M.b;
  private cur = () => (this.view ? clampView(this.view, this.F) : this.F);

  private frac(clientX: number, clientY: number) {
    const r = this.svg.getBoundingClientRect();
    return { fx: clamp((clientX - r.left - M.l) / this.pw(), 0, 1), fy: clamp((M.t + this.ph() - (clientY - r.top)) / this.ph(), 0, 1) };
  }

  private zoomAt(f: number, fx: number, fy: number) {
    const v = this.cur(), F = this.F;
    const cx = v.x0 + (v.x1 - v.x0) * fx, cy = v.y0 + (v.y1 - v.y0) * fy;
    const w = clamp((v.x1 - v.x0) * f, MIN_W, F.x1 - F.x0);
    const h = clamp((v.y1 - v.y0) * f, MIN_H, F.y1 - F.y0);
    this.view = clampView({ x0: cx - w * fx, x1: cx - w * fx + w, y0: cy - h * fy, y1: cy - h * fy + h }, F);
    this.draw();
  }

  private fit() {
    const r = this.result, k = this.s?.chart;
    if (!r || !k) return;
    const set = [r.baseline, ...r.ranked.slice(0, 6).map((e) => e.model)].filter((m) => this.at(m));
    if (set.length < 2) {
      this.view = null;
    } else {
      const lx = set.map((m) => Math.log10(this.at(m)!.cost));
      const ly = set.map((m) => this.at(m)!.score);
      this.view = clampView({ x0: Math.min(...lx) - 0.15, x1: Math.max(...lx) + 0.15, y0: Math.min(...ly) - 4, y1: Math.max(...ly) + 4 }, this.F);
    }
    this.draw();
  }

  private async toggleFs() {
    if (this.fakeFs) {
      this.fakeFs = false;
      return this.onFsChange();
    }
    if (document.fullscreenElement) return void document.exitFullscreen();
    if (this.frame.requestFullscreen) {
      try {
        await this.frame.requestFullscreen();
        return;
      } catch {
        /* blocked: fall back to an overlay */
      }
    }
    this.fakeFs = true;
    this.onFsChange();
  }

  private onFsChange() {
    this.frame.classList.toggle('is-big', this.big);
    this.frame.classList.toggle('is-fake', this.fakeFs);
    this.syncFsButton();
    requestAnimationFrame(() => {
      const r = this.box.getBoundingClientRect();
      this.W = Math.round(r.width);
      this.boxH = Math.round(r.height);
      this.draw();
    });
  }

  private syncFsButton() {
    const on = this.big;
    this.fsBtn.setAttribute('aria-pressed', String(on));
    this.fsBtn.innerHTML = `${FS_ICON(on)} ${on ? 'Exit full screen' : 'Full screen'}`;
  }

  private showTip(name: string) {
    const r = this.result, s = this.s;
    if (!r || !s) return;
    const k = s.chart;
    const m = this.models.find((x) => x.name === name);
    if (!m || !this.at(m)) return;
    this.hoverName = name;
    const V = this.cur();
    const x = M.l + ((Math.log10(this.at(m)!.cost) - V.x0) / (V.x1 - V.x0)) * this.pw();
    const y = M.t + this.ph() - ((this.at(m)!.score - V.y0) / (V.y1 - V.y0)) * this.ph();
    const e: Entry | undefined = r.ranked.find((x) => x.model.name === name);
    const u: Unranked | undefined = r.unranked.find((x) => x.model.name === name);
    const p = this.at(m)!;
    let line: string;
    if (k === 'blend') {
      const cost = (src: 'aa' | 'cb') => changeLabel((m[src]!.cost / r.baseline[src]!.cost - 1) * 100);
      const change = `capability ${changeLabel(p.score)} · cost ${changeLabel((p.cost - 1) * 100)}`;
      line = p.only
        ? `Only on ${p.only === 'aa' ? 'Artificial Analysis' : 'CursorBench'}: ${change}`
        : `Blend: ${change}</span><span class="tip-muted">Cost on AA ${cost('aa')} · on Cursor ${cost('cb')}`;
    } else {
      const score = k === 'aa' ? `Intelligence Index ${fmtScore(k, p.score)}` : `${fmtScore(k, p.score)} solved`;
      line = `${score} · ${usd(p.cost)} per task`;
    }
    const extra =
      name === r.baseline.name
        ? '<span class="tip-you">Your current model</span>'
        : e
          ? `<span class="tip-rank">#${e.rank} · value ${e.value.toFixed(1)}</span>`
          : u
            ? `<span class="tip-muted">${esc(reasonText(u))}</span>`
            : '';
    this.tip.innerHTML = `<strong>${esc(m.name)}</strong><span>${line}</span>${extra}`;
    const left = x > this.W - 260;
    this.tip.style.left = left ? '' : `${x + 14}px`;
    this.tip.style.right = left ? `${this.W - x + 14}px` : '';
    this.tip.style.top = `${Math.max(4, y - 20)}px`;
    this.tip.hidden = false;
  }

  private hideTip() {
    this.hoverName = null;
    this.tip.hidden = true;
  }

  draw() {
    const r = this.result, s = this.s;
    if (!r || !s) return;
    const k = s.chart;
    const b = r.baseline;
    const big = this.big;
    const W = Math.max(300, this.W);
    const H = big ? Math.max(320, this.boxH) : clamp(Math.round(W * 0.5), 320, 480);
    this.H = H;
    if (!big) this.box.style.height = `${H}px`;
    else this.box.style.height = '';
    const pw = W - M.l - M.r, ph = H - M.t - M.b, pb = M.t + ph;
    const V = this.cur();
    const X = (cost: number) => M.l + ((Math.log10(cost) - V.x0) / (V.x1 - V.x0)) * pw;
    const Y = (score: number) => pb - ((score - V.y0) / (V.y1 - V.y0)) * ph;

    // Ranking by both, the cap is on the blended cost, so only the blend tab has a line (at your cost × the cap);
    // ranking by one benchmark, only its own tab does. Dots are faded by the same rule the ranking uses.
    const both = r.effectiveRank === 'both';
    const capCost = k === 'blend' ? (both && s.cap !== 'any' ? 1 + s.cap / 100 : null) : both ? null : r.caps[k];
    const hasCap = capCost !== null && capCost !== Infinity;
    const over = (m: ModelRow) => overCap(m, r, k === 'blend' ? (r.effectiveRank === 'cb' ? 'cb' : 'aa') : k);
    const at = (m: ModelRow) => this.at(m);
    const t = terms(this.query);
    const shown = this.models.filter((m) => at(m) && m.name !== b.name && this.onChart(m, t));
    const found = t.length ? shown.filter((m) => matches(`${m.name} ${labOf(m)}`, t)) : [];
    const hit = new Set(found.map((m) => m.name));
    const inView = (m: ModelRow) => {
      const lx = Math.log10(at(m)!.cost), y = at(m)!.score;
      return lx >= V.x0 && lx <= V.x1 && y >= V.y0 && y <= V.y1;
    };
    const top3 = t.length ? [] : r.ranked.slice(0, 3).filter((e) => at(e.model) && this.labOn(e.model));
    const top3Names = new Set(top3.map((e) => e.model.name));
    const visible = shown.filter(inView);
    const lit = found.filter(inView);
    const labels = t.length ? (lit.length <= 20 ? lit : []) : visible.length <= 14 ? visible.filter((m) => !top3Names.has(m.name)) : [];

    const out: string[] = [];
    out.push(`<defs><clipPath id="plot-clip"><rect x="${M.l}" y="${M.t}" width="${pw}" height="${ph}"/></clipPath>`);
    for (const v of ['A', 'O'] as const)
      out.push(`<marker id="arrow-${v}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${VENDOR_COLOR[v]}"/></marker>`);
    out.push('</defs>');

    // Grid and ticks.
    const yRange = V.y1 - V.y0;
    let yStep = k === 'blend' ? ([5, 10, 25, 50, 100, 200].find((n) => yRange / n <= 8) ?? 500) : yRange > 30 ? 10 : yRange > 12 ? 5 : 2;
    while ((ph / yRange) * yStep < 26) yStep *= 2;
    for (let v = Math.ceil(V.y0 / yStep) * yStep; v <= V.y1 + 1e-9; v += yStep) {
      out.push(`<line x1="${M.l}" x2="${M.l + pw}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eceef1"/>`);
      out.push(`<text x="${M.l - 8}" y="${Y(v) + 4}" text-anchor="end" class="tick">${k === 'aa' ? v : k === 'blend' ? changeLabel(v) : `${v}%`}</text>`);
    }
    let xTicks = (k === 'blend' ? BLEND_TICKS : TICKS).filter((c) => Math.log10(c) >= V.x0 - 1e-9 && Math.log10(c) <= V.x1 + 1e-9);
    const maxX = Math.max(3, Math.floor(pw / 70));
    while (xTicks.length > maxX) xTicks = xTicks.filter((_, i) => i % 2 === 0);
    for (const c of xTicks) {
      out.push(`<line x1="${X(c)}" x2="${X(c)}" y1="${M.t}" y2="${pb}" stroke="#f2f3f5"/>`);
      out.push(`<text x="${X(c)}" y="${pb + 18}" text-anchor="middle" class="tick">${k === 'blend' ? changeLabel((c - 1) * 100) : `$${c}`}</text>`);
    }
    out.push(`<rect x="${M.l}" y="${M.t}" width="${pw}" height="${ph}" fill="none" stroke="#e3e5e9"/>`);

    out.push('<g clip-path="url(#plot-clip)">');
    const bR = at(b);
    // On the blend, two guide lines through your model: up and left of them is better and cheaper.
    if (k === 'blend' && bR) {
      out.push(`<line x1="${X(1)}" x2="${X(1)}" y1="${M.t}" y2="${pb}" stroke="#9aa0ac" stroke-dasharray="3 4"/>`);
      out.push(`<line x1="${M.l}" x2="${M.l + pw}" y1="${Y(0)}" y2="${Y(0)}" stroke="#9aa0ac" stroke-dasharray="3 4"/>`);
      out.push(`<text x="${M.l + 8}" y="${M.t + 16}" class="cap-text">↖ better and cheaper than yours</text>`);
    }
    // Cost cap: dashed line, shaded area beyond it.
    const showCap = !!bR && hasCap;
    if (showCap) {
      const capX = X(capCost!);
      if (capX < M.l + pw) {
        const sx = Math.max(M.l, capX);
        const leftText = capX > M.l + pw - 120;
        out.push(`<rect x="${sx}" y="${M.t}" width="${M.l + pw - sx}" height="${ph}" fill="#f3f4f6"/>`);
        out.push(`<line x1="${capX}" x2="${capX}" y1="${M.t}" y2="${pb}" stroke="#5b6170" stroke-width="1.5" stroke-dasharray="6 4"/>`);
        out.push(`<text x="${leftText ? capX - 6 : capX + 6}" y="${M.t + 16}" text-anchor="${leftText ? 'end' : 'start'}" class="cap-text">Cost cap ${k === 'blend' ? changeLabel((capCost! - 1) * 100) : usd(capCost!)}</text>`);
      }
    }
    this.capLegend.hidden = !showCap && !shown.some(over);

    for (const m of shown) {
      const hov = this.hoverName === m.name;
      const on = hit.has(m.name);
      const p = at(m)!;
      const dim = p.only ? hasCap && p.cost > capCost! : over(m);
      const opacity = t.length ? (on ? 1 : 0.08) : dim ? 0.25 : 1;
      const paint = p.only ? `fill="#fff" stroke="${labColor(m)}" stroke-width="2.5"` : `fill="${labColor(m)}" stroke="#fff" stroke-width="1.5"`;
      out.push(`<circle class="pt" data-name="${esc(m.name)}" cx="${X(at(m)!.cost)}" cy="${Y(at(m)!.score)}" r="${hov || on ? 8 : 6}" ${paint} opacity="${opacity}"/>`);
      if (on) out.push(`<circle class="ring" cx="${X(at(m)!.cost)}" cy="${Y(at(m)!.score)}" r="13" pointer-events="none"/>`);
    }
    // A label sits right beside its own dot or not at all (hover still names it), so it can't be misread.
    type Box = { l: number; r: number; t: number; b: number };
    const box = (cx: number, cy: number, hw: number, hh: number): Box => ({ l: cx - hw, r: cx + hw, t: cy - hh, b: cy + hh });
    const used: Box[] = [...lit, ...(bR ? [r.baseline] : [])].filter((m) => at(m)).map((m) => box(X(at(m)!.cost), Y(at(m)!.score), 8, 8));
    if (bR) used.push(box(X(bR.cost), Y(bR.score) + 33, 90, 14));
    for (const m of [...labels].sort((p, q) => Y(at(p)!.score) - Y(at(q)!.score))) {
      const x = X(at(m)!.cost);
      const y = Y(at(m)!.score);
      const text = shortName(m.name);
      const w = text.length * 6.2;
      const spots: [number, number, 'start' | 'end' | 'middle'][] = [
        [x + 15, y + 4, 'start'], [x - 15, y + 4, 'end'], [x, y - 17, 'middle'], [x, y + 25, 'middle'],
        [x + 11, y - 10, 'start'], [x - 11, y - 10, 'end'], [x + 11, y + 18, 'start'], [x - 11, y + 18, 'end'],
      ];
      for (const [tx, ty, anchor] of spots) {
        const l = anchor === 'start' ? tx : anchor === 'end' ? tx - w : tx - w / 2;
        const b: Box = { l, r: l + w, t: ty - 9, b: ty + 2 };
        if (b.l < M.l || b.r > M.l + pw || b.t < M.t || b.b > M.t + ph) continue;
        if (used.some((u) => b.l < u.r && u.l < b.r && b.t < u.b && u.t < b.b)) continue;
        used.push(b);
        out.push(`<text x="${tx}" y="${ty}" text-anchor="${anchor}" class="pt-label">${esc(text)}</text>`);
        break;
      }
    }

    // Arrows from your model to the best Anthropic and best OpenAI pick.
    const bx = bR ? X(bR.cost) : 0, by = bR ? Y(bR.score) : 0;
    if (bR) {
      for (const v of ['A', 'O'] as const) {
        const e = t.length ? undefined : r.ranked.find((x) => x.model.vendor === v && at(x.model) && this.labOn(x.model));
        if (!e) continue;
        const tx = X(at(e.model)!.cost), ty = Y(at(e.model)!.score);
        const dx = tx - bx, dy = ty - by, len = Math.hypot(dx, dy) || 1;
        if (len < 30) continue;
        out.push(`<line x1="${bx + (dx / len) * 14}" y1="${by + (dy / len) * 14}" x2="${tx - (dx / len) * 13}" y2="${ty - (dy / len) * 13}" stroke="${VENDOR_COLOR[v]}" stroke-width="2.5" marker-end="url(#arrow-${v})" pointer-events="none"/>`);
      }
    }

    // Rank 1-3 badges.
    for (const e of top3) {
      const x = X(at(e.model)!.cost), y = Y(at(e.model)!.score);
      out.push(`<g data-name="${esc(e.model.name)}">
        <circle cx="${x}" cy="${y}" r="14" fill="${ACC}" opacity="0.15"/>
        <circle cx="${x}" cy="${y}" r="7" fill="${labColor(e.model)}" stroke="#fff" stroke-width="2"/>
        <circle cx="${x + 15}" cy="${y - 15}" r="10" fill="${ACC}" stroke="#fff" stroke-width="2"/>
        <text x="${x + 15}" y="${y - 11}" text-anchor="middle" class="rank-num">${e.rank}</text>
      </g>`);
    }

    // Your model: solid dot, soft halo, blue pill.
    if (bR) {
      const text = `You: ${shortName(b.name)}`;
      const w = text.length * 7.3 + 24;
      const px = clamp(bx - w / 2, M.l + 2, M.l + pw - w - 2);
      const py = by + 46 > pb ? by - 46 : by + 20;
      out.push(`<g data-name="${esc(b.name)}">
        <circle cx="${bx}" cy="${by}" r="20" fill="${ACC}" opacity="0.13"/>
        <circle cx="${bx}" cy="${by}" r="9" fill="${VENDOR_COLOR[b.vendor]}" stroke="#fff" stroke-width="3"/>
        <rect x="${px}" y="${py}" width="${w}" height="26" rx="13" fill="${ACC}"/>
        <text x="${px + w / 2}" y="${py + 17.5}" text-anchor="middle" class="pill-text">${esc(text)}</text>
      </g>`);
    }
    out.push('</g>');

    out.push(`<text x="${M.l + pw / 2}" y="${H - 8}" text-anchor="middle" class="axis-title">${k === 'blend' ? 'Cost per task compared with yours (blend of both benchmarks, log scale)' : 'Cost per task, USD (log scale)'}</text>`);
    out.push(`<text x="14" y="${M.t + ph / 2}" transform="rotate(-90 14 ${M.t + ph / 2})" text-anchor="middle" class="axis-title">${k === 'aa' ? 'Intelligence Index (of 100)' : k === 'cb' ? 'CursorBench tasks solved' : 'Capability compared with yours'}</text>`);

    this.svg.setAttribute('width', String(W));
    this.svg.setAttribute('height', String(H));
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const kName = k === 'aa' ? 'Intelligence Index' : k === 'cb' ? 'CursorBench solved' : 'blended capability change';
    this.svg.setAttribute(
      'aria-label',
      `Scatter of ${kName} against cost per task. Your model: ${b.name}${!bR ? ', no data' : k === 'blend' ? ', at the centre lines' : `, ${fmtScore(k, bR.score)} at ${usd(bR.cost)}`}. First choice: ${r.ranked[0]?.model.name ?? 'none'}.`,
    );
    this.svg.innerHTML = out.join('');

    $('#chart-qn').textContent = t.length ? `${found.length} ${found.length === 1 ? 'match' : 'matches'}` : '';
    const zm = $<HTMLButtonElement>('#chart-zm');
    zm.hidden = !found.length;
    zm.textContent = this.zoomedToMatches ? 'Show whole chart' : 'Zoom to matches';
    $('#one-legend').hidden = k !== 'blend';
    this.note.hidden = !!bR;
    if (!bR)
      this.note.textContent =
        k === 'blend'
          ? 'The blend needs your model on both benchmarks, and it is missing from one. Use the other tabs.'
          : `Your model has no ${k === 'aa' ? 'Artificial Analysis' : 'CursorBench'} data, so it is not on this chart.`;
    if (this.hoverName && !this.drag) this.showTip(this.hoverName);
  }
}
