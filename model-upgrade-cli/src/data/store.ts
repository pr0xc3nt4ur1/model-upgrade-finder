import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { SAMPLE_DATASET } from './sample.ts';
import type { Dataset } from './types.ts';

/** Where refreshed data is cached. Override with MODEL_UPGRADE_HOME. */
export function dataHome(): string {
  if (process.env.MODEL_UPGRADE_HOME) return process.env.MODEL_UPGRADE_HOME;
  const xdg = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  return join(xdg, 'model-upgrade');
}
export const cachePath = () => join(dataHome(), 'dataset.json');

export interface Loaded {
  dataset: Dataset;
  origin: 'sample' | 'cache' | 'file';
  path?: string;
  warning?: string;
}

function isDataset(x: unknown): x is Dataset {
  const d = x as Dataset;
  return !!d && d.schema === 1 && Array.isArray(d.models) && !!d.sources?.aa && !!d.sources?.cb;
}

/** Explicit file > refreshed cache > bundled sample. Never throws: falls back to the sample with a warning. */
export function loadDataset(file?: string): Loaded {
  const p = file ?? cachePath();
  if (file || existsSync(p)) {
    try {
      const d = JSON.parse(readFileSync(p, 'utf8'));
      if (isDataset(d)) return { dataset: d, origin: file ? 'file' : 'cache', path: p };
      return { dataset: SAMPLE_DATASET, origin: 'sample', warning: `ignored ${p}: not a model-upgrade dataset` };
    } catch (e) {
      return { dataset: SAMPLE_DATASET, origin: 'sample', warning: `could not read ${p}: ${(e as Error).message}` };
    }
  }
  return { dataset: SAMPLE_DATASET, origin: 'sample' };
}

export function saveDataset(d: Dataset, file = cachePath()): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  return file;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown date';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}
export function ageText(iso: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return 'age unknown';
  return days <= 0 ? 'today' : days === 1 ? '1 day old' : `${days} days old`;
}

/** One line: which data is in use and how old it is. */
export function describeData(l: Loaded, now = new Date()): string {
  const d = l.dataset;
  const kind = l.origin === 'sample' ? 'SAMPLE data (bundled, offline)' : l.origin === 'cache' ? 'refreshed data' : `data file ${l.path}`;
  const s = (k: 'aa' | 'cb') => `${d.sources[k].label}${d.sources[k].version ? ' ' + d.sources[k].version : ''} ${shortDate(d.sources[k].fetchedAt)}`;
  return `${kind} · ${s('aa')} · ${s('cb')} · ${ageText(d.fetchedAt, now)}`;
}
