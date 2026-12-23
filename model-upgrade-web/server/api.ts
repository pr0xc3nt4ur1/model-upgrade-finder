/**
 * Data API. Thin adapter over the terminal app's shared core (read-only):
 * the same dataset, store, collectors and merge, so both apps rank identically.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collectArtificialAnalysis } from '../../model-upgrade-cli/src/data/collectors/artificialAnalysis.ts';
import { collectCursorBench } from '../../model-upgrade-cli/src/data/collectors/cursorBench.ts';
import type { Collected } from '../../model-upgrade-cli/src/data/collectors/types.ts';
import { merge } from '../../model-upgrade-cli/src/data/refresh.ts';
import { loadDataset, saveDataset } from '../../model-upgrade-cli/src/data/store.ts';
import { cleanRoleName, saveRoles } from '../../model-upgrade-cli/src/config.ts';
import type { Dataset, SourceKey } from '../../model-upgrade-cli/src/data/types.ts';

// Keep refreshed data inside this app's folder unless the user points elsewhere.
if (!process.env.MODEL_UPGRADE_HOME) {
  process.env.MODEL_UPGRADE_HOME = fileURLToPath(new URL('../.data', import.meta.url));
}

const DEFAULT_ROLES: Record<string, string> = {
  orchestrator: 'Claude Opus 5.5 · low',
  reviewer: 'Claude Sonnet 5.5 · medium',
  coder: 'Claude Sonnet 5.5 · high',
};
/** The terminal app's config, so both apps share roles. MODEL_UPGRADE_CONFIG points elsewhere (used by the recordings). */
const CLI_CONFIG = process.env.MODEL_UPGRADE_CONFIG || fileURLToPath(new URL('../../model-upgrade-cli/model-upgrade.config.json', import.meta.url));

/** Saved roles: the terminal app's config file if present, else the built-in three. */
export function loadRoles(): Record<string, string> {
  try {
    if (existsSync(CLI_CONFIG)) {
      const raw = JSON.parse(readFileSync(CLI_CONFIG, 'utf8'));
      if (raw?.roles && typeof raw.roles === 'object') return raw.roles;
    }
  } catch {
    /* fall through */
  }
  return { ...DEFAULT_ROLES };
}

/** Sets one role to a model, or removes it (model: null), in the terminal app's config file. */
export function saveRole(body: unknown): { roles: Record<string, string> } {
  const { role, model } = (body ?? {}) as { role?: unknown; model?: unknown };
  const name = typeof role === 'string' ? cleanRoleName(role) : '';
  if (!name) throw Object.assign(new Error('role name is empty'), { status: 400 });
  const roles = { ...loadRoles() };
  if (model === null) {
    // model: null removes the role
    if (!(name in roles)) throw Object.assign(new Error(`no role named ${name}`), { status: 404 });
    delete roles[name];
    saveRoles(roles, CLI_CONFIG);
    return { roles };
  }
  if (typeof model !== 'string' || !loadDataset().dataset.models.some((m) => m.name === model)) {
    throw Object.assign(new Error('unknown model'), { status: 400 });
  }
  roles[name] = model;
  saveRoles(roles, CLI_CONFIG);
  return { roles };
}

export interface DataResponse {
  dataset: Dataset;
  origin: 'sample' | 'cache' | 'file';
  warning?: string;
  roles: Record<string, string>;
}

export function getData(): DataResponse {
  const l = loadDataset();
  return { dataset: l.dataset, origin: l.origin, warning: l.warning, roles: loadRoles() };
}

export interface SourceOutcome {
  source: SourceKey;
  ok: boolean;
  matched: number;
  error?: string;
}

export interface RefreshResponse extends DataResponse {
  changed: boolean;
  outcomes: SourceOutcome[];
}

/** A source must map at least this many rows onto known models, or its data is not used. */
const MIN_MATCHED = 3;

let inFlight: Promise<RefreshResponse> | null = null;

export function refreshData(): Promise<RefreshResponse> {
  inFlight ??= doRefresh().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function doRefresh(): Promise<RefreshResponse> {
  const prev = loadDataset().dataset;
  const jobs: [SourceKey, () => Promise<Collected>][] = [
    ['aa', () => collectArtificialAnalysis({ apiKey: process.env.AA_API_KEY })],
    ['cb', () => collectCursorBench()],
  ];
  const outcomes: SourceOutcome[] = [];
  const good: Partial<Record<SourceKey, Collected>> = {};

  await Promise.all(
    jobs.map(async ([k, run]) => {
      try {
        const c = await run();
        if (!c.rows.length) {
          outcomes.push({ source: k, ok: false, matched: 0, error: c.notes[0] ?? 'no rows found' });
          return;
        }
        // Dry-run the merge: a source that matches almost nothing would wipe that column.
        const trial = merge(prev, { [k]: c }).reports.find((r) => r.source === k);
        const matched = trial?.matched ?? 0;
        if (matched < MIN_MATCHED) {
          outcomes.push({ source: k, ok: false, matched, error: `read ${c.rows.length} rows but only ${matched} matched known models` });
          return;
        }
        good[k] = c;
        outcomes.push({ source: k, ok: true, matched });
      } catch (e) {
        const err = e as Error & { cause?: Error };
        const msg = err.cause?.message ? `${err.message}: ${err.cause.message}` : err.message;
        outcomes.push({ source: k, ok: false, matched: 0, error: msg });
      }
    }),
  );

  const changed = Object.keys(good).length > 0;
  if (changed) {
    const { dataset } = merge(prev, good);
    try {
      saveDataset(dataset);
    } catch (e) {
      const warning = `Could not save refreshed data: ${(e as Error).message}`;
      return { dataset, origin: 'cache', warning, roles: loadRoles(), changed, outcomes: sorted(outcomes) };
    }
  }
  return { ...getData(), changed, outcomes: sorted(outcomes) };
}

const sorted = (o: SourceOutcome[]) => o.sort((a, b) => a.source.localeCompare(b.source));
