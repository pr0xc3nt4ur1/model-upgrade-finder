import type { ModelRow } from './core.ts';

type Lab = NonNullable<ModelRow['lab']>;

export const FIRST_LABS = ['Anthropic', 'OpenAI', 'Google', 'Meta'];
/** Used until a refresh has read the labs; the vendor code already tells these two apart. */
const BY_VENDOR: Partial<Record<ModelRow['vendor'], Lab>> = { A: { name: 'Anthropic', color: '#cc785c' }, O: { name: 'OpenAI', color: '#1f1f1f' } };
const OTHER: Lab = { name: 'Other', color: '#9aa0ac' };

/** "Gemini 4 Neon · low" -> "Gemini": models only CursorBench lists take the lab of their family. */
const family = (name: string) => name.match(/^[A-Za-z]+/)?.[0] ?? name;
let families = new Map<string, Lab>();
export function learnLabs(models: ModelRow[]): void {
  families = new Map(models.filter((m) => m.lab).map((m) => [family(m.name), m.lab!]));
}

const lab = (m: ModelRow) => m.lab ?? families.get(family(m.name)) ?? BY_VENDOR[m.vendor] ?? OTHER;
export const labOf = (m: ModelRow) => lab(m).name;
export const labColor = (m: ModelRow) => lab(m).color;

/** Commas add searches ("gemini, opus high"); the words inside one search must all match. */
export const terms = (q: string) => q.toLowerCase().split(',').map((g) => g.split(/\s+/).filter(Boolean)).filter((g) => g.length);
export const matches = (text: string, t: string[][]) => !t.length || t.some((g) => g.every((w) => text.toLowerCase().includes(w)));
