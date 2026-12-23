import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pct, pts, usd, value1 } from '../src/core/format.ts';
import { resolveModel, search } from '../src/core/search.ts';
import { SAMPLE_MODELS } from '../src/data/sample.ts';

test('delta formatting uses a real minus sign and points', () => {
  assert.equal(pts(17), '+17 pts');
  assert.equal(pts(-5.5), '−5.5 pts');
  assert.equal(pct(-35.6), '−36%');
  assert.equal(usd(0.7), '$0.70');
  assert.equal(value1(41.95), '42.0');
});

test('type-ahead: "opus 5.5 low" finds the exact model first', () => {
  assert.equal(search(SAMPLE_MODELS, 'opus 5.5 low')[0].name, 'Claude Opus 5.5 · low');
});

test('type-ahead: whole-word effort beats substring ("high" before "xhigh")', () => {
  assert.equal(search(SAMPLE_MODELS, 'sol high')[0].name, 'GPT-6.2 Sol · high');
});

test('type-ahead: fuzzy letters still match ("snt 56 med")', () => {
  assert.equal(search(SAMPLE_MODELS, 'snt 5.6 med')[0].name, 'Claude Sonnet 5.6 · medium');
});

test('no match returns empty and resolveModel returns null', () => {
  assert.deepEqual(search(SAMPLE_MODELS, 'llama 9'), []);
  assert.equal(resolveModel(SAMPLE_MODELS, 'llama 9'), null);
});

test('type-ahead: token prefixes, letter/digit split and effort aliases', () => {
  const first = (q: string) => search(SAMPLE_MODELS, q)[0]?.name;
  assert.equal(first('son 5.6 med'), 'Claude Sonnet 5.6 · medium');
  assert.equal(first('gpt sol x'), 'GPT-6.2 Sol · xhigh');
  assert.equal(first('o5.5 l'), 'Claude Opus 5.5 · low');
  assert.equal(first('sonnet5.6 hi'), 'Claude Sonnet 5.6 · high');
  assert.equal(first('sol xh'), 'GPT-6.2 Sol · xhigh');
  assert.equal(first('opus 5.6 lo'), 'Claude Opus 5.6 · low');
});

test('type-ahead: exact effort ranks first, ties go newest version then low → max', () => {
  assert.deepEqual(search(SAMPLE_MODELS, 'sol high', 2).map((m) => m.name), ['GPT-6.2 Sol · high', 'GPT-6.2 Sol · xhigh']);
  assert.deepEqual(search(SAMPLE_MODELS, 'son 5.6', 3).map((m) => m.name), ['Claude Sonnet 5.6 · low', 'Claude Sonnet 5.6 · medium', 'Claude Sonnet 5.6 · high']);
  assert.equal(search(SAMPLE_MODELS, 'opus')[0].name, 'Claude Opus 5.6 · low');
});
