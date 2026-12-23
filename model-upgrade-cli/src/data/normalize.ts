/**
 * Name normaliser: maps the different naming styles of Artificial Analysis and CursorBench
 * ("Claude 5.5 Opus (low)", "claude-opus-5.5-low", "Opus 5.5 · Low", "GPT-6.2 Sol (xhigh)")
 * onto one canonical "model + effort" key. It never guesses: names that do not map to exactly
 * one catalog model are returned as unmatched.
 */
export const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

const NOISE = new Set(['claude', 'anthropic', 'openai', 'google', 'reasoning', 'effort', 'model', 'thinking', 'the']);

function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/extra[\s-]*high|x[\s-]high|very[\s-]high/g, 'xhigh')
    .replace(/\bmaximum\b/g, 'max')
    .replace(/\bmed\b/g, 'medium')
    .replace(/\bminimum\b|\bmin\b/g, 'minimal')
    .replace(/[·()[\]{},:;/_|]/g, ' ')
    // hyphens split words, but keep version numbers like 6.2 intact
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface NameKey {
  /** canonical tokens, sorted, joined by a space */
  base: string;
  effort: Effort | null;
  key: string;
}

const makeKey = (tokens: string[], effort: Effort | null): NameKey => {
  const base = [...tokens].sort().join(' ');
  return { base, effort, key: `${base}|${effort ?? '-'}` };
};

/** Candidate keys for a raw name: with the effort word pulled out (if any), and with it kept as part of the name. */
export function candidateKeys(raw: string): NameKey[] {
  const toks = clean(raw).split(' ').filter((t) => t && !NOISE.has(t));
  const out: NameKey[] = [];
  const effIdx = toks.findLastIndex((t) => (EFFORTS as readonly string[]).includes(t));
  if (effIdx >= 0) out.push(makeKey(toks.filter((_, i) => i !== effIdx), toks[effIdx] as Effort));
  out.push(makeKey(toks, null));
  return out;
}

/** Key for a canonical catalog name "Family Version · effort" (no effort part = null). */
export function catalogKey(name: string): NameKey {
  const [family, effort] = name.split(' · ');
  const toks = clean(family).split(' ').filter((t) => t && !NOISE.has(t));
  const e = effort ? (clean(effort) as Effort) : null;
  return makeKey(toks, e);
}

export interface MatchResult {
  matched: Map<string, string>; // raw -> canonical name
  unmatched: { raw: string; why: string }[];
}

export class NameIndex {
  private byKey = new Map<string, string>();
  constructor(catalogNames: string[], aliases: Record<string, string> = {}) {
    for (const n of catalogNames) this.byKey.set(catalogKey(n).key, n);
    for (const [alias, canonical] of Object.entries(aliases)) for (const k of candidateKeys(alias)) this.byKey.set(k.key, canonical);
  }
  /** Canonical name or an explanation of why not. */
  lookup(raw: string): { name: string } | { why: string } {
    const hits = new Set<string>();
    for (const k of candidateKeys(raw)) {
      const n = this.byKey.get(k.key);
      if (n) hits.add(n);
    }
    if (hits.size === 1) return { name: [...hits][0] };
    if (hits.size > 1) return { why: `ambiguous: ${[...hits].join(' / ')}` };
    return { why: 'no catalog model with this name + effort' };
  }
  matchAll(raws: string[]): MatchResult {
    const matched = new Map<string, string>();
    const unmatched: { raw: string; why: string }[] = [];
    for (const r of raws) {
      const res = this.lookup(r);
      if ('name' in res) matched.set(r, res.name);
      else unmatched.push({ raw: r, why: res.why });
    }
    return { matched, unmatched };
  }
}
