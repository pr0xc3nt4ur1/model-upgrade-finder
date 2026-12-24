/**
 * Name normaliser: maps the different naming styles of Artificial Analysis and CursorBench
 * ("Claude 5.5 Opus (low)", "claude-opus-5.5-low", "Opus 5.5 · Low", "GPT-6.2 Sol (xhigh)")
 * onto one canonical "model + effort" key. It never guesses: names that do not map to exactly
 * one catalog model are returned as unmatched.
 */
export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

const NOISE = new Set(['claude', 'anthropic', 'openai', 'google', 'reasoning', 'effort', 'model', 'thinking', 'the']);

function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/extra[\s-]*high|x[\s-]high|very[\s-]high/g, 'xhigh')
    .replace(/non[\s-]*reasoning/g, 'none')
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
    for (const n of catalogNames) this.add(n);
    for (const [alias, canonical] of Object.entries(aliases)) for (const k of candidateKeys(alias)) this.byKey.set(k.key, canonical);
  }
  /** Adds a catalog name (used when refresh adds a model it had not seen before). */
  add(name: string): void {
    this.byKey.set(catalogKey(name).key, name);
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

/** Effort spellings the sources use, mapped to the canonical effort. */
const EFFORT_WORDS: [RegExp, Effort][] = [
  [/^(extra[\s-]*high|x[\s-]?high|very[\s-]high)$/i, 'xhigh'],
  [/^(max|maximum)$/i, 'max'],
  [/^(minimal|minimum|min)$/i, 'minimal'],
  [/^(medium|med)$/i, 'medium'],
  [/^(none|non[\s-]*reasoning)$/i, 'none'],
  [/^low$/i, 'low'],
  [/^high$/i, 'high'],
];
function effortWord(w: string): Effort | null {
  const t = w.trim();
  for (const [re, e] of EFFORT_WORDS) if (re.test(t)) return e;
  return null;
}

/**
 * Catalog name for a source name the catalog does not know yet, e.g. "GPT-6.1 Terra Medium" ->
 * "GPT-6.1 Terra · medium", "Muse Glimmer 1.5 (xhigh)" -> "Muse Glimmer 1.5 · xhigh", "Beam 1.0" -> "Beam 1.0".
 * Returns null when the name cannot be read cleanly (anything left in brackets, or no letters).
 */
export function newModelName(raw: string): string | null {
  let family = raw.replace(/\s+/g, ' ').trim();
  let effort: Effort | null = null;
  const paren = family.match(/^(.*?)\s*\(([^()]*)\)$/);
  if (paren) {
    effort = effortWord(paren[2]);
    if (!effort) return null;
    family = paren[1].trim();
  } else {
    const tail = family.match(/^(.*?)\s+(extra[\s-]*high|x[\s-]?high|very[\s-]high|maximum|max|minimal|minimum|none|low|medium|med|high)$/i);
    if (tail) { effort = effortWord(tail[2]); family = tail[1].trim(); }
  }
  if (!family || !/[a-z]/i.test(family) || /[()[\]{}]/.test(family)) return null;
  if (/^(opus|sonnet|haiku|fable|mythos)\b/i.test(family)) family = `Claude ${family}`;
  return effort ? `${family} · ${effort}` : family;
}

/** Vendor from the model name: Claude models are Anthropic, GPT and o-series models are OpenAI. */
export function inferVendor(name: string): 'A' | 'O' | 'X' {
  if (/\b(claude|opus|sonnet|haiku|fable|mythos|anthropic)\b/i.test(name)) return 'A';
  if (/\b(gpt|openai|o\d+)\b/i.test(name) || /^gpt-/i.test(name)) return 'O';
  return 'X';
}
