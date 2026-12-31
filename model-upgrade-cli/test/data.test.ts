import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NameIndex, candidateKeys } from '../src/data/normalize.ts';
import { parseAAApi, parseAAHtml } from '../src/data/collectors/artificialAnalysis.ts';
import { parseCursorBenchRows, parseVersion } from '../src/data/collectors/cursorBench.ts';
import { merge } from '../src/data/refresh.ts';
import { SAMPLE_DATASET } from '../src/data/sample.ts';
import { ageText, describeData, loadDataset } from '../src/data/store.ts';

const idx = new NameIndex(SAMPLE_DATASET.models.map((m) => m.name));

test('normaliser maps both sources\' spellings to one model + effort', () => {
  for (const raw of ['Claude Opus 5.5 (low)', 'claude-opus-5.5-low', 'Opus 5.5 · Low', 'Claude 5.5 Opus Low', 'opus 5.5 low effort'])
    assert.deepEqual(idx.lookup(raw), { name: 'Claude Opus 5.5 · low' }, raw);
  assert.deepEqual(idx.lookup('GPT-6.2 Sol (extra high)'), { name: 'GPT-6.2 Sol · xhigh' });
  assert.deepEqual(idx.lookup('gpt-6.2-sol-x-high'), { name: 'GPT-6.2 Sol · xhigh' });
});

test('"Max" can be an effort or part of the name: Qwen4 Max resolves without guessing', () => {
  assert.deepEqual(idx.lookup('Qwen4 Max'), { name: 'Qwen4 Max' });
  assert.equal(candidateKeys('Qwen4 Max').length, 2);
});

test('unknown names are flagged, not guessed', () => {
  const r = idx.lookup('Claude Opus 5.7 (low)');
  assert.ok('why' in r);
  const all = idx.matchAll(['GPT-6.2 Sol (medium)', 'Llama 9 Ultra']);
  assert.equal(all.matched.get('GPT-6.2 Sol (medium)'), 'GPT-6.2 Sol · medium');
  assert.deepEqual(all.unmatched.map((u) => u.raw), ['Llama 9 Ultra']);
});

test('AA API parser reads score + cost per task, skips rows without cost', () => {
  const { rows, notes } = parseAAApi({ data: [
    { name: 'Claude Opus 5.5 (low)', evaluations: { artificial_analysis_intelligence_index: 33 }, cost_per_task: 1.2 },
    { name: 'GPT-6.2 Sol (high)', evaluations: { artificial_analysis_intelligence_index: 51 } },
  ] });
  assert.deepEqual(rows, [{ raw: 'Claude Opus 5.5 (low)', score: 33, cost: 1.2 }]);
  assert.equal(notes.length, 1);
});

test('AA page parser extracts embedded JSON objects (escaped Next.js payload)', () => {
  const html = '<script>self.__next_f.push([1,"{\\"name\\":\\"GPT-6.2 Sol (medium)\\",\\"intelligence_index\\":48,\\"cost_per_task\\":0.47}"])</script>';
  assert.deepEqual(parseAAHtml(html).rows, [{ raw: 'GPT-6.2 Sol (medium)', score: 48, cost: 0.47 }]);
  assert.equal(parseAAHtml('<html></html>').rows.length, 0);
  const nested = '{\\"name\\":\\"MiniMax-M4 (Max)\\",\\"shortName\\":\\"MiniMax-M4 (max)\\",\\"intelligenceIndex\\":42.7126,\\"price1mInputTokens\\":0.8,\\"intelligenceIndexCostPerTask\\":{\\"cost\\":{\\"total\\":1.9069,\\"input\\":1.3}}}';
  assert.deepEqual(parseAAHtml(nested).rows, [{ raw: 'MiniMax-M4 (max)', score: 42.7, cost: 1.91 }]);
});

test('CursorBench row parser', () => {
  const rows = parseCursorBenchRows([
    ['#', 'Model', 'Solved', 'Cost / task'],
    ['1', 'GPT-6.3 Astra (max)', '67.4%', '$11.20'],
    ['2', 'Claude Opus 5.6 · high', '61.1 %', '$3.20'],
  ]);
  assert.deepEqual(rows, [
    { raw: 'GPT-6.3 Astra (max)', score: 67.4, cost: 11.2 },
    { raw: 'Claude Opus 5.6 · high', score: 61.1, cost: 3.2 },
  ]);
  assert.equal(parseVersion('Leaderboard · CursorBench 4.1 results'), '4.1');
});

test('merge: matched rows update, unlisted models and missing sources keep old values', () => {
  const { dataset, reports } = merge(SAMPLE_DATASET, {
    cb: { source: 'cb', url: 'u', fetchedAt: '2026-12-24T00:00:00Z', rows: [{ raw: 'Claude Opus 5.5 (low)', score: 41, cost: 1.3 }, { raw: 'Mystery 1', score: 1, cost: 1 }], notes: [] },
  });
  const opus = dataset.models.find((m) => m.name === 'Claude Opus 5.5 · low')!;
  assert.deepEqual(opus.cb, { score: 41, cost: 1.3 });
  assert.deepEqual(opus.aa, { score: 32, cost: 1.16 }); // AA untouched
  assert.deepEqual(dataset.models.find((m) => m.name === 'GPT-6.2 Sol · high')!.cb, { score: 52.1, cost: 1.05 });
  assert.match(reports[0].notes.at(-1)!, /kept their previous CB values/);
  assert.equal(dataset.sample, false);
  assert.equal(dataset.sources.aa.fetchedAt, SAMPLE_DATASET.sources.aa.fetchedAt);
  assert.deepEqual(reports[0].added, ['Mystery 1']);
  assert.deepEqual(reports[0].unmatched, []);
});

test('merge: an effort the catalog lacks is added, and both sources land on the same row', () => {
  const at = '2026-12-24T00:00:00Z';
  const { dataset, reports } = merge(SAMPLE_DATASET, {
    aa: { source: 'aa', url: 'u', fetchedAt: at, rows: [{ raw: 'GPT-6.1 Terra (low)', score: 25, cost: 0.08 }, { raw: 'GPT-6.1 Terra (non-reasoning)', score: 28, cost: 0.27 }], notes: [] },
    cb: { source: 'cb', url: 'u', fetchedAt: at, rows: [{ raw: 'GPT-6.1 Terra Low', score: 34.9, cost: 0.17 }, { raw: 'GPT-6.1 Terra None', score: 32.5, cost: 0.39 }], notes: [] },
  });
  const low = dataset.models.filter((m) => m.name === 'GPT-6.1 Terra · low');
  assert.equal(low.length, 1);
  assert.deepEqual(low[0], { name: 'GPT-6.1 Terra · low', vendor: 'O', aa: { score: 25, cost: 0.08 }, cb: { score: 34.9, cost: 0.17 } });
  assert.deepEqual(dataset.models.find((m) => m.name === 'GPT-6.1 Terra · none')!.cb, { score: 32.5, cost: 0.39 });
  assert.equal(reports.flatMap((r) => r.added).length, 2);
});

test('store: falls back to the sample and says so', () => {
  process.env.MODEL_UPGRADE_HOME = '/nonexistent-model-upgrade-test';
  const l = loadDataset();
  assert.equal(l.origin, 'sample');
  assert.match(describeData(l, new Date('2026-12-30T06:00:00Z')), /^SAMPLE data .* 7 days old$/);
  assert.equal(ageText('2026-12-23T06:00:00Z', new Date('2026-12-23T07:00:00Z')), 'today');
});

test('blend chart point: the same averages as the cards, relative to your model', async () => {
  const { chartPoint, rank, DEFAULT_OPTIONS } = await import('../src/core/rank.ts');
  const { SAMPLE_DATASET } = await import('../src/data/sample.ts');
  const r = rank(SAMPLE_DATASET.models, SAMPLE_DATASET.models.find((m) => m.name === 'Claude Opus 5.5 · low')!, DEFAULT_OPTIONS);
  const top = r.ranked[0]!;
  const p = chartPoint(top.model, 'blend', r.baseline, DEFAULT_OPTIONS.aaWeight)!;
  assert.ok(Math.abs(p.score - top.capability) < 1e-9);
  assert.ok(Math.abs((1 - p.cost) * 100 - top.saving) < 1e-9);
  assert.deepEqual(chartPoint(r.baseline, 'blend', r.baseline, 0.5), { score: 0, cost: 1 });
  assert.equal(chartPoint({ ...top.model, cb: null }, 'blend', r.baseline, 0.5), null);
});

test('AA page rows carry their own creator, and merge keeps it', () => {
  const model = (name: string, lab: string, color: string) =>
    `{"shortName":"${name}","intelligenceIndex":40,"intelligenceIndexCostPerTask":{"cost":{"total":1.5}},"creator":{"id":"x","slug":"x","name":"${lab}","logo":"/x.svg","color":"${color}"}}`;
  const { rows } = parseAAHtml(model('GPT-6.1 Terra (low)', 'OpenAI', '#1f1f1f') + model('Claude Sonnet 5.6 (low)', 'Anthropic', '#cc785c'));
  assert.deepEqual(rows.map((r) => r.lab), [{ name: 'OpenAI', color: '#1f1f1f' }, { name: 'Anthropic', color: '#cc785c' }]);
  const { dataset } = merge(SAMPLE_DATASET, { aa: { source: 'aa', url: 'u', fetchedAt: '2026-12-31T00:00:00Z', rows, notes: [] } });
  assert.equal(dataset.models.find((m) => m.name === 'GPT-6.1 Terra · low')?.lab?.name, 'OpenAI');
});
