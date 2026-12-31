/** Vendor code: A = Anthropic, O = OpenAI, X = any other vendor. */
export type Vendor = 'A' | 'O' | 'X';
export type SourceKey = 'aa' | 'cb';

/** One benchmark reading: score (AA Intelligence Index 0-100, or CursorBench % solved) and USD cost per task. */
export interface Reading {
  score: number;
  cost: number;
}

/** The company behind a model, with the colour Artificial Analysis gives it. */
export interface Lab {
  name: string;
  color: string;
}

/** A model at one reasoning effort, e.g. "Claude Opus 5.5 · low". */
export interface ModelRow {
  name: string;
  vendor: Vendor;
  /** Absent until an Artificial Analysis read provides it. */
  lab?: Lab;
  aa: Reading | null;
  cb: Reading | null;
}

export interface SourceMeta {
  label: string;
  url: string;
  /** ISO timestamp of when this source was read. */
  fetchedAt: string;
  version?: string;
}

export interface Dataset {
  schema: 1;
  /** ISO timestamp of the newest source read. */
  fetchedAt: string;
  /** true for the bundled sample, false for data written by `refresh`. */
  sample: boolean;
  sources: Record<SourceKey, SourceMeta>;
  models: ModelRow[];
}

export const VENDOR_NAME: Record<Vendor, string> = { A: 'Anthropic', O: 'OpenAI', X: 'Other' };
export const SOURCE_NAME: Record<SourceKey, string> = { aa: 'Artificial Analysis', cb: 'CursorBench' };
