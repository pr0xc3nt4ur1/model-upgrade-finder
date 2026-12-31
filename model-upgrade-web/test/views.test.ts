import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rank, SAMPLE_DATASET } from '../src/lib/core.ts';
import { DEFAULT_UI } from '../src/lib/state.ts';
import { bestLineHtml, podiumHtml } from '../src/views/podium.ts';
import { tableBody } from '../src/views/table.ts';

const models = SAMPLE_DATASET.models;
const base = models.find((m) => m.name === DEFAULT_UI.base)!;
const r = rank(models, base);
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('top 3 cards', () => {
  const html = podiumHtml(r);
  it('shows 1st / 2nd / 3rd with value, mix and the four aligned rows', () => {
    const t = text(html);
    assert.match(t, /1st OpenAI 42\.0 value score GPT-6\.2 Sol · medium/);
    assert.match(t, /2nd .*41\.6/);
    assert.match(t, /3rd .*40\.0/);
    assert.match(t, /capability \+\d+% · cost −\d+%/);
    for (const label of ['Intelligence Index', 'AA cost / task', 'CursorBench', 'Cursor cost / task']) assert.ok(t.includes(label), label);
    assert.match(t, /Intelligence Index \+16 pts 32 → 48/);
    assert.match(t, /AA cost \/ task −59% \$1\.16 → \$0\.47/);
  });
  it('best Anthropic and best OpenAI line with rank numbers', () => {
    const t = text(bestLineHtml(r, DEFAULT_UI));
    assert.match(t, /Best Anthropic: #4 Claude Sonnet 5\.6 · medium/);
    assert.match(t, /Best OpenAI: #1 GPT-6\.2 Sol · medium/);
  });
});

describe('full ranking table', () => {
  it('ranked rows in order, then the baseline row', () => {
    const t = text(tableBody(r, DEFAULT_UI));
    const order = ['GPT-6.2 Sol · medium', 'GPT-6.2 Sol · high', 'GPT-6.2 Sol · xhigh', 'Claude Sonnet 5.6 · medium', 'Claude Sonnet 5.6 · low', 'GPT-6.3 Astra · low', 'Claude Opus 5.5 · low'];
    let at = -1;
    for (const n of order) {
      const i = t.indexOf(n);
      assert.ok(i > at, `${n} in order`);
      at = i;
    }
    assert.match(t, /Your current model/);
    assert.ok(!t.includes('Not in Cursor'), 'rest hidden by default');
  });
  it('value cell: score, then Capability and Cost on their own rows', () => {
    const html = tableBody(r, DEFAULT_UI);
    assert.match(text(html), /42\.0 Capability \+\d+% Cost −\d+%/);
  });
  it('"Also show the rest" adds non-qualifying models with a reason', () => {
    const t = text(tableBody(r, { ...DEFAULT_UI, showAll: true }));
    assert.match(t, /GPT-6\.1 Terra · max OpenAI · Not in Cursor/);
    assert.match(t, /Over cap \(blend /);
  });
  it('numbers every model with both benchmarks and keeps the number while filtering', () => {
    const all = { ...DEFAULT_UI, showAll: true };
    assert.match(text(tableBody(r, all)), /#8 Claude Opus 5\.6 · low/);
    let label = '';
    const only = text(tableBody(r, all, 'opus 5.6', (n) => (label = n)));
    assert.match(only, /#8 Claude Opus 5\.6 · low/);
    assert.ok(!/GPT/.test(only));
    assert.match(label, /^\d+ matches$/);
  });
  it('escapes model names', () => {
    const evil = [...models, { name: '<img src=x onerror=alert(1)>', vendor: 'O' as const, aa: { score: 50, cost: 0.5 }, cb: { score: 51, cost: 0.8 } }];
    const html = tableBody(rank(evil, base), DEFAULT_UI);
    assert.ok(!html.includes('<img'));
  });
});
