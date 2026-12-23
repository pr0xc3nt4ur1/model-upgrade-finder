import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rank, search, SAMPLE_DATASET } from '../src/lib/core.ts';
import { reasonText } from '../src/lib/ui.ts';

const models = SAMPLE_DATASET.models;
const base = models.find((m) => m.name === 'Claude Opus 5.5 · low')!;
const top = (r: ReturnType<typeof rank>) => r.ranked.map((e) => [e.model.name, Number(e.value.toFixed(1))]);

describe('ranking (shared core, same as the terminal app)', () => {
  it('default: Opus 5.5 low, cap +10%, both sources, Anthropic + OpenAI', () => {
    const r = rank(models, base, { cap: 10, minGain: 0, rankBy: 'both', scope: 'AO', capabilityWeight: 0.7, aaWeight: 0.5 });
    assert.deepEqual(top(r), [
      ['GPT-6.2 Sol · medium', 42.0],
      ['GPT-6.2 Sol · high', 41.6],
      ['GPT-6.2 Sol · xhigh', 40.0],
      ['Claude Sonnet 5.6 · medium', 39.1],
      ['Claude Sonnet 5.6 · low', 37.6],
      ['GPT-6.3 Astra · low', 29.5],
    ]);
    assert.equal(r.best.A?.rank, 4);
    assert.equal(r.best.O?.rank, 1);
    assert.ok(Math.abs(r.caps.aa! - 1.276) < 1e-9);
    assert.ok(Math.abs(r.caps.cb! - 1.54) < 1e-9);
  });

  it('w = 0.5 puts Sonnet 5.6 low second', () => {
    const r = rank(models, base, { capabilityWeight: 0.5 });
    assert.deepEqual(top(r).slice(0, 2), [
      ['GPT-6.2 Sol · medium', 44.6],
      ['Claude Sonnet 5.6 · low', 40.9],
    ]);
  });

  it('hard filters: every ranked model is better by the minimum and within the cap on both sources', () => {
    const r = rank(models, base, { cap: 0, minGain: 5 });
    assert.ok(r.ranked.length > 0);
    for (const e of r.ranked)
      for (const k of ['aa', 'cb'] as const) {
        assert.ok(e.deltas[k]!.pts >= 5);
        assert.ok(e.deltas[k]!.costTo <= e.deltas[k]!.costFrom + 1e-9);
      }
  });

  it('single-source mode ignores the other source', () => {
    const r = rank(models, base, { rankBy: 'aa', scope: 'AOX' });
    assert.ok(r.ranked.some((e) => e.model.cb === null));
  });

  it('explains why a model is not ranked, in plain words', () => {
    const r = rank(models, base);
    const why = (n: string) => reasonText(r.unranked.find((u) => u.model.name === n)!);
    assert.equal(why('Claude Opus 5.5 · low'), 'Your current model');
    assert.equal(why('Claude Opus 5.6 · low'), 'Over cap (AA $1.44 > $1.28)');
    assert.equal(why('GPT-6.1 Terra · max'), 'Not in Cursor');
  });
});

describe('type-ahead search', () => {
  it('"opus 5.5 low" finds Claude Opus 5.5 · low first', () => {
    assert.equal(search(models, 'opus 5.5 low')[0].name, 'Claude Opus 5.5 · low');
  });
  it('partial words match live', () => {
    assert.ok(search(models, 'son 5.6').some((m) => m.name === 'Claude Sonnet 5.6 · medium'));
  });
});
