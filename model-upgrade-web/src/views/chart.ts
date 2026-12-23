import type { Entry, ModelRow, RankResult, SourceKey, Unranked } from '../lib/core.ts';
import { inScope, shortName } from '../lib/core.ts';
import type { UiState } from '../lib/state.ts';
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
const MIN_W = 0.08;
const MIN_H = 3;
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

function fullView(models: ModelRow[], k: SourceKey): View {
  const rs = models.map((m) => m[k]).filter((r) => r !== null);
  if (!rs.length) return { x0: -1.5, x1: 1.6, y0: 0, y1: 100 };
  const lx = rs.map((r) => Math.log10(r!.cost));
  const ys = rs.map((r) => r!.score);
  return {
    x0: Math.min(...lx) - 0.2,
    x1: Math.max(...lx) + 0.2,
    y0: Math.max(0, Math.floor((Math.min(...ys) - 4) / 5) * 5),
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
  }

  update(models: ModelRow[], result: RankResult, s: UiState) {
    const key = `${s.chart}|${result.baseline.name}|${models.length}`;
    if (key !== this.key) {
      this.key = key;
      this.view = null;
      this.F = fullView(models, s.chart);
    }
    this.models = models;
    this.result = result;
    this.s = s;
    this.draw();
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
    const set = [r.baseline, ...r.ranked.slice(0, 6).map((e) => e.model)].filter((m) => m[k]);
    if (set.length < 2) {
      this.view = null;
    } else {
      const lx = set.map((m) => Math.log10(m[k]!.cost));
      const ly = set.map((m) => m[k]!.score);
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
    if (!m || !m[k]) return;
    this.hoverName = name;
    const V = this.cur();
    const x = M.l + ((Math.log10(m[k]!.cost) - V.x0) / (V.x1 - V.x0)) * this.pw();
    const y = M.t + this.ph() - ((m[k]!.score - V.y0) / (V.y1 - V.y0)) * this.ph();
    const e: Entry | undefined = r.ranked.find((x) => x.model.name === name);
    const u: Unranked | undefined = r.unranked.find((x) => x.model.name === name);
    const score = k === 'aa' ? `Intelligence Index ${fmtScore(k, m[k]!.score)}` : `${fmtScore(k, m[k]!.score)} solved`;
    const extra =
      name === r.baseline.name
        ? '<span class="tip-you">Your current model</span>'
        : e
          ? `<span class="tip-rank">#${e.rank} · value ${e.value.toFixed(1)}</span>`
          : u
            ? `<span class="tip-muted">${esc(reasonText(u))}</span>`
            : '';
    this.tip.innerHTML = `<strong>${esc(m.name)}</strong><span>${score} · ${usd(m[k]!.cost)} per task</span>${extra}`;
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

    const capCost = r.caps[k];
    const hasCap = capCost !== null && capCost !== Infinity;
    const over = (m: ModelRow) => hasCap && m[k]!.cost > capCost! + 1e-9;
    const shown = this.models.filter((m) => m[k] && m.name !== b.name && inScope(s.scope, m.vendor));
    const inView = (m: ModelRow) => {
      const lx = Math.log10(m[k]!.cost), y = m[k]!.score;
      return lx >= V.x0 && lx <= V.x1 && y >= V.y0 && y <= V.y1;
    };
    const top3 = r.ranked.slice(0, 3).filter((e) => e.model[k]);
    const top3Names = new Set(top3.map((e) => e.model.name));
    const visible = shown.filter(inView);
    const labels = visible.length <= 14 ? visible.filter((m) => !top3Names.has(m.name)) : [];

    const out: string[] = [];
    out.push(`<defs><clipPath id="plot-clip"><rect x="${M.l}" y="${M.t}" width="${pw}" height="${ph}"/></clipPath>`);
    for (const v of ['A', 'O'] as const)
      out.push(`<marker id="arrow-${v}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${VENDOR_COLOR[v]}"/></marker>`);
    out.push('</defs>');

    // Grid and ticks.
    const yRange = V.y1 - V.y0;
    let yStep = yRange > 30 ? 10 : yRange > 12 ? 5 : 2;
    while ((ph / yRange) * yStep < 26) yStep *= 2;
    for (let v = Math.ceil(V.y0 / yStep) * yStep; v <= V.y1 + 1e-9; v += yStep) {
      out.push(`<line x1="${M.l}" x2="${M.l + pw}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eceef1"/>`);
      out.push(`<text x="${M.l - 8}" y="${Y(v) + 4}" text-anchor="end" class="tick">${k === 'aa' ? v : `${v}%`}</text>`);
    }
    let xTicks = TICKS.filter((c) => Math.log10(c) >= V.x0 - 1e-9 && Math.log10(c) <= V.x1 + 1e-9);
    const maxX = Math.max(3, Math.floor(pw / 70));
    while (xTicks.length > maxX) xTicks = xTicks.filter((_, i) => i % 2 === 0);
    for (const c of xTicks) {
      out.push(`<line x1="${X(c)}" x2="${X(c)}" y1="${M.t}" y2="${pb}" stroke="#f2f3f5"/>`);
      out.push(`<text x="${X(c)}" y="${pb + 18}" text-anchor="middle" class="tick">$${c}</text>`);
    }
    out.push(`<rect x="${M.l}" y="${M.t}" width="${pw}" height="${ph}" fill="none" stroke="#e3e5e9"/>`);

    out.push('<g clip-path="url(#plot-clip)">');
    // Cost cap: dashed line, shaded area beyond it.
    const bR = b[k];
    const showCap = !!bR && hasCap;
    if (showCap) {
      const capX = X(capCost!);
      if (capX < M.l + pw) {
        const sx = Math.max(M.l, capX);
        const leftText = capX > M.l + pw - 120;
        out.push(`<rect x="${sx}" y="${M.t}" width="${M.l + pw - sx}" height="${ph}" fill="#f3f4f6"/>`);
        out.push(`<line x1="${capX}" x2="${capX}" y1="${M.t}" y2="${pb}" stroke="#5b6170" stroke-width="1.5" stroke-dasharray="6 4"/>`);
        out.push(`<text x="${leftText ? capX - 6 : capX + 6}" y="${M.t + 16}" text-anchor="${leftText ? 'end' : 'start'}" class="cap-text">Cost cap ${usd(capCost!)}</text>`);
      }
    }
    this.capLegend.hidden = !showCap;

    for (const m of shown) {
      const hov = this.hoverName === m.name;
      out.push(`<circle data-name="${esc(m.name)}" cx="${X(m[k]!.cost)}" cy="${Y(m[k]!.score)}" r="${hov ? 8 : 6}" fill="${VENDOR_COLOR[m.vendor]}" stroke="#fff" stroke-width="1.5" opacity="${over(m) ? 0.25 : 1}"/>`);
    }
    for (const m of labels) {
      const x = X(m[k]!.cost), y = Y(m[k]!.score);
      const left = x > M.l + pw - 140;
      out.push(`<text x="${left ? x - 10 : x + 10}" y="${y + 4}" text-anchor="${left ? 'end' : 'start'}" class="pt-label">${esc(shortName(m.name))}</text>`);
    }

    // Arrows from your model to the best Anthropic and best OpenAI pick.
    const bx = bR ? X(bR.cost) : 0, by = bR ? Y(bR.score) : 0;
    if (bR) {
      for (const v of ['A', 'O'] as const) {
        const e = r.ranked.find((x) => x.model.vendor === v && x.model[k]);
        if (!e) continue;
        const tx = X(e.model[k]!.cost), ty = Y(e.model[k]!.score);
        const dx = tx - bx, dy = ty - by, len = Math.hypot(dx, dy) || 1;
        if (len < 30) continue;
        out.push(`<line x1="${bx + (dx / len) * 14}" y1="${by + (dy / len) * 14}" x2="${tx - (dx / len) * 13}" y2="${ty - (dy / len) * 13}" stroke="${VENDOR_COLOR[v]}" stroke-width="2.5" marker-end="url(#arrow-${v})" pointer-events="none"/>`);
      }
    }

    // Rank 1-3 badges.
    for (const e of top3) {
      const x = X(e.model[k]!.cost), y = Y(e.model[k]!.score);
      out.push(`<g data-name="${esc(e.model.name)}">
        <circle cx="${x}" cy="${y}" r="14" fill="${ACC}" opacity="0.15"/>
        <circle cx="${x}" cy="${y}" r="7" fill="${VENDOR_COLOR[e.model.vendor]}" stroke="#fff" stroke-width="2"/>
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

    out.push(`<text x="${M.l + pw / 2}" y="${H - 8}" text-anchor="middle" class="axis-title">Cost per task, USD (log scale)</text>`);
    out.push(`<text x="14" y="${M.t + ph / 2}" transform="rotate(-90 14 ${M.t + ph / 2})" text-anchor="middle" class="axis-title">${k === 'aa' ? 'Intelligence Index (of 100)' : 'CursorBench tasks solved'}</text>`);

    this.svg.setAttribute('width', String(W));
    this.svg.setAttribute('height', String(H));
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const kName = k === 'aa' ? 'Intelligence Index' : 'CursorBench solved';
    this.svg.setAttribute(
      'aria-label',
      `Scatter of ${kName} against cost per task. Your model: ${b.name}${bR ? `, ${fmtScore(k, bR.score)} at ${usd(bR.cost)}` : ', no data'}. First choice: ${r.ranked[0]?.model.name ?? 'none'}.`,
    );
    this.svg.innerHTML = out.join('');

    this.note.hidden = !!bR;
    if (!bR) this.note.textContent = `Your model has no ${k === 'aa' ? 'Artificial Analysis' : 'CursorBench'} data, so it is not on this chart.`;
    if (this.hoverName && !this.drag) this.showTip(this.hoverName);
  }
}
