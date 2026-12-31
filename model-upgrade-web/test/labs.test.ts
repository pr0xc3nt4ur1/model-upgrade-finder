import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelRow } from '../src/lib/core.ts';
import { labColor, labOf, learnLabs, matches, terms } from '../src/lib/labs.ts';

const row = (name: string, vendor: ModelRow['vendor'], lab?: ModelRow['lab']): ModelRow => ({ name, vendor, aa: null, cb: null, ...(lab ? { lab } : {}) });

test('commas add searches, words inside one search must all match', () => {
  const t = terms('gemini, opus high,');
  assert.ok(matches('Gemini 4 Neon · low', t));
  assert.ok(matches('Claude Opus 5.5 · high', t));
  assert.ok(!matches('Claude Opus 5.5 · low', t));
  assert.ok(matches('anything', terms('  , ')));
});

test('lab comes from the data, then the family, then the vendor, then Other', () => {
  const google = { name: 'Google', color: '#34A853' };
  const read = row('Gemini 4 Neon · high', 'X', google);
  const sibling = row('Gemini 4 Neon · low', 'X');
  learnLabs([read, sibling]);
  assert.equal(labOf(read), 'Google');
  assert.equal(labColor(sibling), '#34A853');
  assert.equal(labOf(row('GPT-6 Luna · max', 'O')), 'OpenAI');
  assert.equal(labOf(row('Nobody 1 · low', 'X')), 'Other');
});
