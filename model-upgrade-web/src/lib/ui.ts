import type { ModelRow, SourceKey, Unranked, Vendor } from './core.ts';
import { num } from './core.ts';

export const ACC = '#2350d8';
export const GOOD = '#17663a';
export const BAD = '#b3261e';
export const VENDOR_COLOR: Record<Vendor, string> = { A: '#cc785c', O: '#16181d', X: '#b8bcc4' };
export const VENDOR_LABEL: Record<Vendor, string> = { A: 'Anthropic', O: 'OpenAI', X: 'Other vendor' };
export const SRC_SHORT: Record<SourceKey, string> = { aa: 'Artificial Analysis', cb: 'CursorBench' };

export const usd = (x: number) => (x >= 10 ? `$${x.toFixed(1)}` : `$${x.toFixed(2)}`);
export const fmtScore = (k: SourceKey, x: number) => (k === 'aa' ? num(x) : `${num(x)}%`);
export const tone = (x: number) => (x > 0 ? 'good' : x < 0 ? 'bad' : 'flat');

/** Friendly reason for a model that did not qualify (core gives a short code). */
export function reasonText(u: Unranked): string {
  const r = u.reason;
  if (u.isBaseline) return 'Your current model';
  if (u.short) return u.short.charAt(0).toUpperCase() + u.short.slice(1);
  const src = (s: string) => (s.includes('AA') || s.includes('Artificial') ? 'Artificial Analysis' : 'CursorBench');
  if (r.startsWith('not in ')) return `Not in ${r.slice(7)}`;
  if (r.startsWith('yours not in ')) return `Your model is not in ${r.slice(13)}`;
  if (r === 'over cost cap (blend)') return 'Over your cost cap on the blend';
  if (r === 'not better (blend)') return 'Not better than yours on the blend';
  if (r.startsWith('over cost cap')) return `Over your cost cap on ${src(r)}`;
  if (r.startsWith('not better')) return `Not better than yours on ${src(r)}`;
  if (r.startsWith('gain below')) return 'Gain below your minimum';
  return r.charAt(0).toUpperCase() + r.slice(1);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function readAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MON[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function ageText(iso: string, now = Date.now()): string {
  const ms = now - new Date(iso).getTime();
  if (Number.isNaN(ms)) return 'age unknown';
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h} h old`;
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day old' : `${d} days old`;
}

export const hasSource = (m: ModelRow, k: SourceKey) => m[k] !== null;

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape text for HTML/SVG markup. Model names come from scraped data, so always escape. */
export const esc = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => ESC[c]);

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
