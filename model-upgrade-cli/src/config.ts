import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Cap, RankBy, RankOptions, Scope } from './core/rank.ts';
import { DEFAULT_OPTIONS } from './core/rank.ts';

export interface Config {
  roles: Record<string, string>;
  defaults: RankOptions;
  path: string | null;
}

export const DEFAULT_ROLES: Record<string, string> = {
  orchestrator: 'Claude Opus 5.5 · low',
  reviewer: 'Claude Sonnet 5.5 · medium',
  coder: 'Claude Sonnet 5.5 · high',
};

/** The app's own folder, so an agent running it from anywhere gets the same saved roles. */
export const APP_CONFIG = fileURLToPath(new URL('../model-upgrade.config.json', import.meta.url));

/** --config > ./model-upgrade.config.json > <app folder>/model-upgrade.config.json > ~/.config/model-upgrade/config.json > built-in roles. */
export function configCandidates(explicit?: string): string[] {
  if (explicit) return [resolve(explicit)];
  const xdg = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return [...new Set([resolve('model-upgrade.config.json'), APP_CONFIG]), join(xdg, 'model-upgrade', 'config.json')];
}

const isCap = (x: unknown): x is Cap => x === 'any' || (typeof x === 'number' && Number.isFinite(x));
const clamp01 = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);

export function loadConfig(explicit?: string): Config {
  for (const p of configCandidates(explicit)) {
    if (!existsSync(p)) continue;
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    const d = raw.defaults ?? {};
    return {
      path: p,
      roles: { ...(raw.roles && typeof raw.roles === 'object' ? raw.roles : DEFAULT_ROLES) },
      defaults: {
        cap: isCap(d.cap) ? d.cap : DEFAULT_OPTIONS.cap,
        minGain: typeof d.minGain === 'number' ? d.minGain : DEFAULT_OPTIONS.minGain,
        rankBy: (['both', 'aa', 'cb'] as RankBy[]).includes(d.rankBy) ? d.rankBy : DEFAULT_OPTIONS.rankBy,
        scope: (['AO', 'A', 'O', 'AOX'] as Scope[]).includes(d.vendors) ? d.vendors : DEFAULT_OPTIONS.scope,
        capabilityWeight: clamp01(d.capabilityWeight, DEFAULT_OPTIONS.capabilityWeight),
        aaWeight: clamp01(d.aaWeight, DEFAULT_OPTIONS.aaWeight),
      },
    };
  }
  return { path: null, roles: { ...DEFAULT_ROLES }, defaults: { ...DEFAULT_OPTIONS } };
}

/**
 * Saves roles into the config file (the one loaded, else ./model-upgrade.config.json).
 * Keeps every other key in the file. Returns the path written.
 */
export function saveRoles(roles: Record<string, string>, path: string | null): string {
  const p = path ?? resolve('model-upgrade.config.json');
  let raw: Record<string, unknown> = {};
  if (existsSync(p)) raw = JSON.parse(readFileSync(p, 'utf8'));
  raw.roles = roles;
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(raw, null, 2) + '\n');
  return p;
}

/** Role names are short, lower-case words. */
export const cleanRoleName = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
