import type { Cap, RankBy, Scope } from './rank.ts';

export const MINUS = '\u2212';
export const sgn = (x: number) => (x > 0 ? '+' : x < 0 ? MINUS : '±');
/** Integer when it rounds to one, else one decimal. */
export const num = (x: number) => {
  const a = Math.abs(x);
  const r1 = Math.round(a * 10) / 10;
  return Number.isInteger(r1) ? String(Math.round(r1)) : r1.toFixed(1);
};
export const pts = (d: number) => `${sgn(d)}${num(d)} pts`;
export const pct = (x: number) => {
  const r = Math.round(x);
  return `${r > 0 ? '+' : r < 0 ? MINUS : '±'}${Math.abs(r)}%`;
};
export const usd = (x: number) => (x === Infinity ? 'no cap' : `$${x.toFixed(x > 0 && x < 0.01 ? 3 : 2)}`);
export const fmtScore = (k: 'aa' | 'cb', x: number) => (k === 'aa' ? num(x) : `${num(x)}%`);
export const arrow = (a: string, b: string) => `${a} → ${b}`;
export const value1 = (x: number) => (x < 0 ? MINUS : '') + Math.abs(x).toFixed(1);
export const ORD = ['1st', '2nd', '3rd'];
export const ordinal = (r: number) => (r <= 3 ? ORD[r - 1] : `#${r}`);

export const capLabel = (cap: Cap) =>
  cap === 'any' ? 'any cost' : cap < 0 ? `≥${-cap}% cheaper` : cap === 0 ? 'same or cheaper' : `up to +${cap}%`;
export const RANK_LABEL: Record<RankBy, string> = { both: 'both sources', aa: 'Artificial Analysis', cb: 'CursorBench' };
export const SCOPE_LABEL: Record<Scope, string> = { AO: 'Anthropic + OpenAI', A: 'Anthropic only', O: 'OpenAI only', AOX: 'all vendors' };
export const shortName = (n: string) => n.replace(/^Claude /, '');
export const pctW = (w: number) => `${Math.round(w * 100)}%`;
