/** Minimal cell-buffer renderer: draw into a grid, then emit one ANSI string per frame. */
export interface Style {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  underline?: boolean;
}

interface Cell { ch: string; s: Style }

export type ColorMode = 'none' | '256' | 'truecolor';

export function detectColorMode(stream: { isTTY?: boolean }): ColorMode {
  if (process.env.NO_COLOR || process.env.MODEL_UPGRADE_NO_COLOR) return 'none';
  if (process.env.FORCE_COLOR === '0') return 'none';
  if (!stream.isTTY && !process.env.FORCE_COLOR) return 'none';
  const ct = process.env.COLORTERM ?? '';
  if (/truecolor|24bit/i.test(ct)) return 'truecolor';
  if (process.env.TERM_PROGRAM === 'Apple_Terminal') return '256';
  return /256|kitty|alacritty|wezterm|ghostty/.test(process.env.TERM ?? '') || process.env.TERM_PROGRAM ? 'truecolor' : '256';
}

const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function to256(h: string): number {
  const [r, g, b] = hex(h);
  if (Math.abs(r - g) < 10 && Math.abs(g - b) < 10) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return 232 + Math.round(((r - 8) / 247) * 24);
  }
  const q = (v: number) => (v < 48 ? 0 : v < 115 ? 1 : Math.round((v - 35) / 40));
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

function sgr(s: Style, mode: ColorMode): string {
  if (mode === 'none') return '';
  const p: string[] = ['0'];
  if (s.bold) p.push('1');
  if (s.dim) p.push('2');
  if (s.underline) p.push('4');
  if (s.fg) p.push(mode === 'truecolor' ? `38;2;${hex(s.fg).join(';')}` : `38;5;${to256(s.fg)}`);
  if (s.bg) p.push(mode === 'truecolor' ? `48;2;${hex(s.bg).join(';')}` : `48;5;${to256(s.bg)}`);
  return `\x1b[${p.join(';')}m`;
}
const same = (a: Style, b: Style) => a.fg === b.fg && a.bg === b.bg && !!a.bold === !!b.bold && !!a.dim === !!b.dim && !!a.underline === !!b.underline;

export const BOX = { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' };

/** Mouse event in 0-based cell coordinates. */
export interface MouseEv {
  kind: 'press' | 'release' | 'drag' | 'wheel';
  button: number; // 0 left, 1 middle, 2 right
  x: number;
  y: number;
  dir?: 1 | -1; // wheel: -1 up, 1 down
}

/** Clickable / scrollable area registered while drawing. Later regions sit on top of earlier ones. */
export interface Region {
  x: number; y: number; w: number; h: number;
  id?: string;
  click?: (ev: MouseEv) => void;
  wheel?: (ev: MouseEv) => void;
}

export class Screen {
  cells: Cell[][];
  w: number;
  h: number;
  regions: Region[] = [];
  /** Register a region (topmost = last registered). */
  region(r: Region) {
    if (r.w > 0 && r.h > 0) this.regions.push(r);
  }
  /** Topmost region containing (x, y) that handles the given event kind. */
  hit(x: number, y: number, kind: 'click' | 'wheel' = 'click'): Region | undefined {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h && r[kind]) return r;
    }
    return undefined;
  }
  /** Removes regions under an overlay so clicks don't reach what it covers. */
  block(x: number, y: number, w: number, h: number) {
    this.region({ x, y, w, h, id: 'block', click: () => {}, wheel: () => {} });
  }
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = Array.from({ length: h }, () => Array.from({ length: w }, () => ({ ch: ' ', s: {} })));
  }
  put(x: number, y: number, ch: string, s: Style = {}) {
    if (y < 0 || y >= this.h || x < 0 || x >= this.w) return;
    const c = this.cells[y][x];
    c.ch = ch;
    c.s = { ...s, bg: s.bg ?? c.s.bg };
  }
  /** Draws text, clipped to maxW (ellipsis if cut). Returns the x after the text. */
  text(x: number, y: number, str: string, s: Style = {}, maxW = Infinity): number {
    let chars = [...str];
    if (chars.length > maxW) chars = maxW <= 1 ? chars.slice(0, maxW) : [...chars.slice(0, maxW - 1), '…'];
    chars.forEach((ch, i) => this.put(x + i, y, ch, s));
    return x + chars.length;
  }
  /** Right-aligned text ending at column xEnd (exclusive). */
  textR(xEnd: number, y: number, str: string, s: Style = {}) {
    return this.text(xEnd - [...str].length, y, str, s);
  }
  fill(x: number, y: number, w: number, h: number, s: Style, ch = ' ') {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (j < 0 || j >= this.h || i < 0 || i >= this.w) continue;
      this.cells[j][i] = { ch, s: { ...s } };
    }
  }
  /** Tint background without touching text. */
  tint(x: number, y: number, w: number, bg: string) {
    for (let i = x; i < x + w; i++) if (y >= 0 && y < this.h && i >= 0 && i < this.w) this.cells[y][i].s = { ...this.cells[y][i].s, bg };
  }
  box(x: number, y: number, w: number, h: number, s: Style, title?: string, titleStyle?: Style) {
    if (w < 2 || h < 2) return;
    this.put(x, y, BOX.tl, s); this.put(x + w - 1, y, BOX.tr, s);
    this.put(x, y + h - 1, BOX.bl, s); this.put(x + w - 1, y + h - 1, BOX.br, s);
    for (let i = x + 1; i < x + w - 1; i++) { this.put(i, y, BOX.h, s); this.put(i, y + h - 1, BOX.h, s); }
    for (let j = y + 1; j < y + h - 1; j++) { this.put(x, j, BOX.v, s); this.put(x + w - 1, j, BOX.v, s); }
    if (title) this.text(x + 2, y, ` ${title} `, titleStyle ?? { ...s, bold: true }, w - 4);
  }
  /** Full frame as ANSI (cursor home + every row). */
  toAnsi(mode: ColorMode): string {
    let out = '';
    for (let y = 0; y < this.h; y++) {
      let cur: Style | null = null;
      out += `\x1b[${y + 1};1H`;
      for (const c of this.cells[y]) {
        if (!cur || !same(cur, c.s)) { out += sgr(c.s, mode); cur = c.s; }
        out += c.ch;
      }
      if (mode !== 'none') out += '\x1b[0m';
    }
    return out;
  }
  /** Rows as lines (with colours unless mode = none), trailing spaces trimmed when uncoloured. */
  toLines(mode: ColorMode): string[] {
    return this.cells.map((row) => {
      if (mode === 'none') return row.map((c) => c.ch).join('').replace(/\s+$/, '');
      let out = '', cur: Style | null = null;
      let last = row.length;
      while (last > 0 && row[last - 1].ch === ' ' && !row[last - 1].s.bg) last--;
      for (const c of row.slice(0, last)) {
        if (!cur || !same(cur, c.s)) { out += sgr(c.s, mode); cur = c.s; }
        out += c.ch;
      }
      return out + '\x1b[0m';
    });
  }
}
