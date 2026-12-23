import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCheck, checkMarkdown } from '../src/check.ts';
import { SAMPLE_DATASET } from '../src/data/sample.ts';
import { DEFAULT_OPTIONS } from '../src/core/rank.ts';

const data = { dataset: SAMPLE_DATASET, origin: 'sample' as const };
const now = new Date('2026-12-23T12:00:00Z');

test('check: Opus 5.5 low gets a same-vendor (Anthropic) upgrade and an any-vendor pick', () => {
  const rep = runCheck(data, [{ role: 'orchestrator', query: 'opus 5.5 low' }], { ...DEFAULT_OPTIONS }, null, now);
  const r = rep.results[0];
  assert.equal(r.current?.vendor, 'Anthropic');
  assert.equal(r.sameVendor?.vendor, 'Anthropic');
  assert.equal(r.anyVendor?.name, 'GPT-6.2 Sol · medium');
  assert.equal(rep.upgradesFound, 1);
  assert.equal(rep.data.sample, true);
  const md = checkMarkdown(rep);
  assert.match(md, /WARNING/);
  assert.match(md, /\| orchestrator \| Claude Opus 5\.5 · low \| \*\*Claude Sonnet 5\.6/);
  assert.match(md, /switch Claude Opus 5\.5 · low → Claude Sonnet 5\.6/);
});

test('check: an unknown model is reported, not thrown', () => {
  const rep = runCheck(data, [{ role: null, query: 'zzz nothing' }], { ...DEFAULT_OPTIONS }, null, now);
  assert.equal(rep.results[0].current, null);
  assert.ok(rep.results[0].note);
  assert.equal(rep.upgradesFound, 0);
});

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const BIN = fileURLToPath(new URL('../bin/model-upgrade.js', import.meta.url));

test('models: lists every model, filters by vendor and search, and has a JSON form', () => {
  const run = (...a: string[]) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8' });
  const json = JSON.parse(run('models', '--json').stdout);
  assert.ok(json.count >= 30);
  assert.ok(json.models.every((m: { name: string }) => typeof m.name === 'string'));
  const anth = JSON.parse(run('models', '--vendors', 'A', '--json').stdout);
  assert.ok(anth.models.length > 0 && anth.models.every((m: { vendor: string }) => m.vendor === 'Anthropic'));
  const son = run('models', 'sonnet 5.6').stdout;
  assert.match(son, /\| Claude Sonnet 5\.6 · low \| Anthropic \|/);
  assert.doesNotMatch(son, /GPT-6/);
});
