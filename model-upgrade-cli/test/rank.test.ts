import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, type RankOptions } from '../src/core/rank.ts';
import { SAMPLE_MODELS } from '../src/data/sample.ts';
import { delta, qualifies, DEFAULT_OPTIONS } from '../src/core/rank.ts';

const OPUS = SAMPLE_MODELS.find((m) => m.name === 'Claude Opus 5.5 · low')!;
const names = (o: Partial<RankOptions> = {}) => rank(SAMPLE_MODELS, OPUS, o).ranked.map((e) => e.model.name);

test('default value ranking (w=0.7, ws=0.5, cap +10%, both, A+O)', () => {
  const r = rank(SAMPLE_MODELS, OPUS);
  assert.deepEqual(r.ranked.map((e) => [e.model.name, +e.value.toFixed(1)]), [
    ['GPT-6.2 Sol · medium', 42.0],
    ['GPT-6.2 Sol · high', 41.6],
    ['GPT-6.2 Sol · xhigh', 40.0],
    ['Claude Sonnet 5.6 · medium', 39.1],
    ['Claude Sonnet 5.6 · low', 37.6],
    ['GPT-6.2 Sol · max', 35.3], // dearer on Cursor alone, within the cap on the blend
    ['GPT-6.3 Astra · low', 29.5],
  ]);
});

test('w = 0.5 moves Sonnet 5.6 low to 2nd', () => {
  assert.deepEqual(names({ capabilityWeight: 0.5 }).slice(0, 2), ['GPT-6.2 Sol · medium', 'Claude Sonnet 5.6 · low']);
});

test('w = 1 reproduces the mockup capability-only order (average of the two % gains)', () => {
  assert.deepEqual(names({ capabilityWeight: 1 }), [
    'GPT-6.2 Sol · max', 'GPT-6.2 Sol · xhigh', 'GPT-6.2 Sol · high', 'Claude Sonnet 5.6 · medium',
    'GPT-6.2 Sol · medium', 'Claude Sonnet 5.6 · low', 'GPT-6.3 Astra · low',
  ]);
});

test('value formula: w·G + (1−w)·S with G, S weighted by ws', () => {
  const r = rank(SAMPLE_MODELS, OPUS, { aaWeight: 0.3, capabilityWeight: 0.6 });
  const e = r.ranked[0];
  const a = e.deltas.aa!, c = e.deltas.cb!;
  const G = 0.3 * a.gainPct + 0.7 * c.gainPct, S = 0.3 * a.savePct + 0.7 * c.savePct;
  assert.ok(Math.abs(e.value - (0.6 * G + 0.4 * S)) < 1e-9);
  assert.ok(Math.abs(e.capability - G) < 1e-9 && Math.abs(e.saving - S) < 1e-9);
});

test('cost cap is a hard filter (same or cheaper vs any)', () => {
  const same = rank(SAMPLE_MODELS, OPUS, { cap: 0 });
  for (const e of same.ranked) assert.ok(e.saving >= -1e-9, 'blended cost is no higher than yours');
  const any = rank(SAMPLE_MODELS, OPUS, { cap: 'any' });
  assert.ok(any.ranked.length > same.ranked.length);
  assert.equal(any.caps.aa, Infinity);
  assert.ok(any.ranked.some((e) => e.model.name === 'Claude Opus 5.6 · max'));
});

test('cap boundary is inclusive and the $ caps are reported per source', () => {
  const r = rank(SAMPLE_MODELS, OPUS, { cap: 10 });
  assert.ok(Math.abs(r.caps.aa! - 1.276) < 1e-9 && Math.abs(r.caps.cb! - 1.54) < 1e-9);
  const m = { name: 'edge', vendor: 'O' as const, aa: { score: 40, cost: 1.16 * 1.1 }, cb: { score: 45, cost: 1.54 } };
  assert.ok(qualifies(m, OPUS, 'aa', { ...DEFAULT_OPTIONS, cap: 10 }) && qualifies(m, OPUS, 'cb', { ...DEFAULT_OPTIONS, cap: 10 }));
});

test('min gain filters by points in every ranking source', () => {
  const r = rank(SAMPLE_MODELS, OPUS, { minGain: 10 });
  for (const e of r.ranked) assert.ok((e.deltas.aa!.pts + e.deltas.cb!.pts) / 2 >= 10); // blended points
  assert.ok(!r.ranked.some((e) => e.model.name === 'GPT-6.3 Astra · low'));
});

test('ranking by both, the cap and the gain are judged on the blend, not on each benchmark', () => {
  // 71% cheaper on AA, 13% dearer on Cursor: 29% cheaper on the blend
  const base = { name: 'base', vendor: 'O' as const, aa: { score: 24.4, cost: 0.27 }, cb: { score: 32.8, cost: 0.15 } };
  const m = { name: 'mixed', vendor: 'O' as const, aa: { score: 25, cost: 0.08 }, cb: { score: 34.9, cost: 0.17 } };
  for (const cap of [10, 0, -20] as const) assert.equal(rank([base, m], base, { cap }).ranked.length, 1, `cap ${cap}`);
  assert.equal(rank([base, m], base, { cap: 10, rankBy: 'cb' }).ranked.length, 0, 'CursorBench alone still says over cap');
  const tight = rank([base, m], base, { cap: -40 });
  assert.equal(tight.diagnosis!.code, 'over-cap');
  assert.deepEqual(rank([base, m], base, tight.diagnosis!.fix).ranked.map((e) => e.model.name), ['mixed']);
});

test('both mode requires data in both sources; single-source mode does not', () => {
  const both = names();
  assert.ok(!both.includes('GPT-6.1 Terra · xhigh')); // AA only
  assert.ok(names({ rankBy: 'aa' }).includes('GPT-6.1 Terra · xhigh'));
});

test('single-source value uses that source only', () => {
  const r = rank(SAMPLE_MODELS, OPUS, { rankBy: 'cb' });
  const e = r.ranked[0];
  const d = e.deltas.cb!;
  assert.ok(Math.abs(e.value - (0.7 * d.gainPct + 0.3 * d.savePct)) < 1e-9);
});

test('vendor scope and best-per-vendor ranks', () => {
  const r = rank(SAMPLE_MODELS, OPUS);
  assert.equal(r.best.overall!.entry.model.name, 'GPT-6.2 Sol · medium');
  assert.deepEqual([r.best.A!.rank, r.best.A!.entry.model.name], [4, 'Claude Sonnet 5.6 · medium']);
  assert.deepEqual([r.best.O!.rank, r.best.O!.entry.model.name], [1, 'GPT-6.2 Sol · medium']);
  assert.ok(names({ scope: 'A' }).every((n) => n.startsWith('Claude')));
  assert.ok(names({ scope: 'O' }).every((n) => n.startsWith('GPT')));
  assert.ok(names({ scope: 'AOX', cap: 'any' }).some((n) => n.startsWith('Gemini')));
});

test('ties go to the cheaper model', () => {
  const base = { name: 'base', vendor: 'A' as const, aa: { score: 40, cost: 1 }, cb: { score: 40, cost: 1 } };
  const mk = (name: string, cost: number) => ({ name, vendor: 'O' as const, aa: { score: 50, cost }, cb: { score: 50, cost } });
  // w = 1 so value depends on score only: identical value, so order by cost
  const r = rank([base, mk('dear', 0.9), mk('cheap', 0.5)], base, { capabilityWeight: 1 });
  assert.deepEqual(r.ranked.map((e) => e.model.name), ['cheap', 'dear']);
});

test('baseline never ranks and unranked models carry a reason', () => {
  const r = rank(SAMPLE_MODELS, OPUS);
  assert.ok(!r.ranked.some((e) => e.model.name === OPUS.name));
  assert.equal(r.unranked[0].model.name, OPUS.name);
  const fable = r.unranked.find((u) => u.model.name === 'Claude Fable 5.2 · max')!;
  assert.equal(fable.reason, 'not in CursorBench');
  assert.match(r.unranked.find((u) => u.model.name === 'Claude Opus 5.6 · max')!.reason, /over cost cap/);
});

test('delta reports points and from → to', () => {
  const d = delta(SAMPLE_MODELS.find((m) => m.name === 'Claude Sonnet 5.6 · medium')!, OPUS, 'aa')!;
  assert.deepEqual([d.from, d.to, d.pts, d.costFrom, d.costTo, Math.round(d.costPct)], [32, 49, 17, 1.16, 0.74, -36]);
});

// --- Bug fix: baseline missing a source in "both" mode (GPT-6 Luna · max has AA only) ---
const LUNA = SAMPLE_MODELS.find((m) => m.name === 'GPT-6 Luna · max')!;

test('both mode falls back to AA when the baseline is not in CursorBench', () => {
  const r = rank(SAMPLE_MODELS, LUNA, { rankBy: 'both', cap: 15, scope: 'AOX' });
  assert.equal(r.effectiveRank, 'aa');
  assert.equal(r.fallbackReason, 'baseline-missing-cb');
  assert.equal(r.notice, "Your model isn't in CursorBench, so ranking uses Artificial Analysis only");
  assert.deepEqual(r.ranked.slice(0, 2).map((e) => e.model.name), ['Muse Ember 1.1 · max', 'GPT-6.1 Terra · high']);
  // same answer as asking for AA directly
  assert.deepEqual(r.ranked.map((e) => e.model.name), rank(SAMPLE_MODELS, LUNA, { rankBy: 'aa', cap: 15, scope: 'AOX' }).ranked.map((e) => e.model.name));
  assert.equal(r.diagnosis, null);
});

test('no fallback when the baseline has both sources', () => {
  const r = rank(SAMPLE_MODELS, OPUS);
  assert.equal(r.effectiveRank, 'both');
  assert.equal(r.fallbackReason, null);
  assert.equal(r.notice, null);
});

test('baseline with no data at all says so plainly', () => {
  const ghost = { name: 'Ghost · low', vendor: 'O' as const, aa: null, cb: null };
  const r = rank([...SAMPLE_MODELS, ghost], ghost);
  assert.equal(r.effectiveRank, null);
  assert.equal(r.ranked.length, 0);
  assert.equal(r.diagnosis!.code, 'baseline-missing');
  assert.match(r.diagnosis!.text, /no score in Artificial Analysis or CursorBench/);
});

test('empty result names the cost cap as the blocker, with a fix that works', () => {
  const r = rank(SAMPLE_MODELS, LUNA, { rankBy: 'both', cap: 0, scope: 'AOX' });
  // Muse Ember is cheaper, so with all vendors it still qualifies; restrict to A+O to empty the list
  const e = rank(SAMPLE_MODELS, LUNA, { rankBy: 'both', cap: 0, scope: 'AO' });
  assert.ok(r.ranked.length > 0);
  assert.equal(e.ranked.length, 0);
  assert.equal(e.diagnosis!.code, 'over-cap');
  assert.match(e.diagnosis!.text, /models score higher but cost more than \$0\.27 \(cheapest: GPT-6\.1 Terra · high at \$0\.30, \+11%\)\. Try \+15%\./);
  assert.deepEqual(e.diagnosis!.fix, { cap: 15 });
  assert.equal(rank(SAMPLE_MODELS, LUNA, { rankBy: 'both', scope: 'AO', ...e.diagnosis!.fix }).ranked[0].model.name, 'GPT-6.1 Terra · high');
});

test('empty result names min gain, then the vendor filter', () => {
  const g = rank(SAMPLE_MODELS, OPUS, { minGain: 30 });
  assert.equal(g.diagnosis!.code, 'min-gain');
  assert.deepEqual(g.diagnosis!.fix, { minGain: 0 });
  // Only Muse Ember (vendor X) beats Luna at its own price or less
  const v = rank(SAMPLE_MODELS, LUNA, { rankBy: 'aa', cap: 0, scope: 'AO' });
  const over = v.diagnosis!.code; // over-cap wins first: some A+O models are better but dearer
  assert.equal(over, 'over-cap');
  const only = rank(SAMPLE_MODELS.filter((m) => m.vendor === 'X' || m.name === LUNA.name), LUNA, { rankBy: 'aa', cap: 0, scope: 'AO' });
  assert.equal(only.diagnosis!.code, 'vendor-filter');
  assert.match(only.diagnosis!.text, /hides \d+ qualifying models? \(best: Muse Ember 1\.1 · max\)/);
  assert.deepEqual(only.diagnosis!.fix, { scope: 'AOX' });
});

test('single-source rank with the baseline missing that source suggests the other', () => {
  const r = rank(SAMPLE_MODELS, LUNA, { rankBy: 'cb' });
  assert.equal(r.ranked.length, 0);
  assert.equal(r.diagnosis!.code, 'baseline-missing');
  assert.deepEqual(r.diagnosis!.fix, { rankBy: 'aa' });
});

test('precise short reasons', () => {
  const r = rank(SAMPLE_MODELS, OPUS);
  const s = (n: string) => r.unranked.find((u) => u.model.name === n)!.short;
  assert.equal(s('Claude Opus 5.5 · low'), 'your model');
  assert.equal(s('Claude Fable 5.2 · max'), 'not in Cursor');
  assert.equal(s('Claude Opus 5.6 · max'), 'over cap (blend +992% > +10%)');
  assert.match(r.unranked.find((u) => u.code === 'lower-score')!.short, /^lower score \(blend\)$/);
  const one = rank(SAMPLE_MODELS, OPUS, { rankBy: 'aa' });
  assert.equal(one.unranked.find((u) => u.model.name === 'Claude Opus 5.6 · max')!.short, 'over cap (AA $12.50 > $1.28)');
  const m = rank(SAMPLE_MODELS, OPUS, { minGain: 30 });
  assert.match(m.unranked.find((u) => u.code === 'below-min')!.short, /^below min gain/);
  const cb = rank(SAMPLE_MODELS, LUNA, { rankBy: 'cb' });
  assert.equal(cb.unranked.find((u) => !u.isBaseline)!.short, 'you: not in Cursor');
});
