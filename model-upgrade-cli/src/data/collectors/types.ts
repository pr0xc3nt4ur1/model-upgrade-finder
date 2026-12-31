import type { Lab, SourceKey } from '../types.ts';

export interface RawReading {
  /** Name exactly as the source writes it. */
  raw: string;
  score: number;
  cost: number;
  lab?: Lab;
}

export interface Collected {
  source: SourceKey;
  url: string;
  fetchedAt: string;
  version?: string;
  rows: RawReading[];
  notes: string[];
}

export type Fetch = typeof fetch;
/** Generic client name only: no user or machine details are sent. */
export const USER_AGENT = 'model-upgrade/0.1 (+terminal app)';
