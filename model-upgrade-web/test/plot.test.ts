import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModelRow } from '../src/lib/core.ts';
import { plotPoint } from '../src/views/chart.ts';

const row = (aa: ModelRow['aa'], cb: ModelRow['cb']): ModelRow => ({ name: 'X · low', vendor: 'X', aa, cb });
const base = row({ score: 40, cost: 1 }, { score: 50, cost: 2 });

test('on the Blend a one-benchmark model is placed by that benchmark and marked', () => {
  assert.deepEqual(plotPoint(row({ score: 50, cost: 0.5 }, null), 'blend', base, 0.5), { score: 25, cost: 0.5, only: 'aa' });
  assert.deepEqual(plotPoint(row(null, { score: 25, cost: 3 }), 'blend', base, 0.5), { score: -50, cost: 1.5, only: 'cb' });
  assert.equal(plotPoint(row(null, null), 'blend', base, 0.5), null);
});

test('a model with both benchmarks, or a single-benchmark tab, is unchanged', () => {
  assert.equal(plotPoint(base, 'blend', base, 0.5)?.only, undefined);
  assert.equal(plotPoint(row(null, { score: 25, cost: 3 }), 'aa', base, 0.5), null);
});
