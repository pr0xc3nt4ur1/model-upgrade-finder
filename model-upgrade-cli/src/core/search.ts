import type { ModelRow } from '../data/types.ts';

/** Lower-case, drop vendor prefixes and separators. */
export const normQuery = (t: string) =>
  t.toLowerCase().replace(/claude|gpt-?|·|\(|\)|,/g, ' ').replace(/\s+/g, ' ').trim();

const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
/** Short effort spellings people type. */
const EFFORT_ALIAS: Record<string, string> = {
  lo: 'low', l: 'low', med: 'medium', mid: 'medium', m: 'medium', hi: 'high', h: 'high',
  xh: 'xhigh', xhi: 'xhigh', 'x-high': 'xhigh', 'extra-high': 'xhigh', x: 'xhigh', mx: 'max', maximum: 'max', min: 'minimal',
};

/** Splits "o5.5" into "o" + "5.5" and "sonnet5.6" into "sonnet" + "5.6". */
export function tokens(q: string): string[] {
  return normQuery(q)
    .split(' ')
    .flatMap((t) => t.split(/(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/))
    .filter(Boolean);
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i === needle.length;
}

const effortOf = (name: string) => {
  const e = name.split('·')[1]?.trim().toLowerCase();
  return e && EFFORTS.includes(e) ? e : null;
};

const base = (m: ModelRow) => m.name.split('·')[0].trim();
const effIdx = (m: ModelRow) => {
  const e = effortOf(m.name);
  return e ? EFFORTS.indexOf(e) : -1;
};

/**
 * Fuzzy type-ahead. Every query token must match a word of the name:
 *  exact word 5, word prefix 3, substring 2, in-order letters 1 (tokens of 3+ letters).
 * Effort aliases (lo, med, hi, xh, max) count as the effort word, and an exact effort match
 * gets a bonus, so "sol high" ranks high before xhigh. Ties: shorter model name, newer version first, then effort low → max.
 */
export function search(models: ModelRow[], query: string, limit = 8): ModelRow[] {
  const toks = tokens(query);
  if (!toks.length) return [];
  const scored: { m: ModelRow; s: number; i: number }[] = [];
  models.forEach((m, i) => {
    const n = normQuery(m.name);
    const words = n.split(' ');
    const compact = n.replace(/ /g, '');
    const eff = effortOf(m.name);
    let s = 0;
    const used = new Set<number>();
    for (const t of toks) {
      const alias = EFFORT_ALIAS[t];
      // effort tokens: exact effort or its alias
      if (eff && (t === eff || alias === eff)) { s += 8; continue; }
      let best = 0, at = -1;
      words.forEach((w, j) => {
        if (used.has(j)) return;
        const v = w === t ? 5 : w.startsWith(t) ? 3 : w.includes(t) ? 2 : 0;
        if (v > best) { best = v; at = j; }
      });
      if (!best && t.length >= 3 && isSubsequence(t, compact)) best = 1;
      if (!best) return;
      if (at >= 0) used.add(at);
      s += best;
    }
    scored.push({ m, s, i });
  });
  return scored
    .sort((a, b) => b.s - a.s || base(a.m).length - base(b.m).length || base(b.m).localeCompare(base(a.m), "en", { numeric: true }) || effIdx(a.m) - effIdx(b.m) || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.m);
}

/** Best single match, or null. Exact (case-insensitive) name wins. */
export function resolveModel(models: ModelRow[], query: string): ModelRow | null {
  const exact = models.find((m) => m.name.toLowerCase() === query.trim().toLowerCase());
  return exact ?? search(models, query, 1)[0] ?? null;
}
