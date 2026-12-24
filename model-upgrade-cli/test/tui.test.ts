import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleMouse, parseKeys } from '../src/tui/app.ts';
import { renderFrame } from '../src/tui/frame.ts';
import { handleKey, initialState, result, stepCap, type State } from '../src/tui/state.ts';
import { SAMPLE_DATASET } from '../src/data/sample.ts';
import { DEFAULT_OPTIONS } from '../src/core/rank.ts';
import { DARK } from '../src/render/theme.ts';
import { DEFAULT_ROLES } from '../src/config.ts';
import type { MouseEv } from '../src/render/screen.ts';

const fresh = (base = 'Claude Opus 5.5 · low', opts = {}) =>
  initialState({ dataset: SAMPLE_DATASET, origin: 'sample' }, { ...DEFAULT_ROLES }, base, { ...DEFAULT_OPTIONS, ...opts });
const frame = (s: State, w = 150, h = 44) => renderFrame(s, w, h, DARK).screen;
const lines = (s: State, w = 150, h = 44) => frame(s, w, h).toLines('none');
const type = (s: State, text: string) => { for (const ch of text) handleKey(s, ch); };

/** Position of the first occurrence of text on screen (after `from` rows). */
function find(s: State, text: string, w = 150, h = 44, from = 0): { x: number; y: number } {
  const ls = lines(s, w, h);
  for (let y = from; y < ls.length; y++) {
    const x = ls[y].indexOf(text);
    if (x >= 0) return { x, y };
  }
  throw new Error(`"${text}" not on screen`);
}
const ev = (kind: MouseEv['kind'], x: number, y: number, dir?: 1 | -1): MouseEv => ({ kind, button: 0, x, y, dir });
function click(s: State, text: string, dx = 0, from = 0) {
  const p = find(s, text, 150, 44, from);
  handleMouse(s, frame(s), ev('press', p.x + dx, p.y));
}

/* ── input parsing ── */

test('key parser splits escape sequences, pasted text and SGR mouse events', () => {
  assert.deepEqual(parseKeys('\x1b[Aab\r\t\x1b[Z\x7f'), ['up', 'a', 'b', 'enter', 'tab', 'shift-tab', 'backspace']);
  assert.deepEqual(parseKeys('\x1b[<0;10;5M\x1b[<0;10;5m\x1b[<32;12;6M\x1b[<64;3;4M\x1b[<65;3;4M'), [
    { kind: 'press', button: 0, x: 9, y: 4 },
    { kind: 'release', button: 0, x: 9, y: 4 },
    { kind: 'drag', button: 0, x: 11, y: 5 },
    { kind: 'wheel', button: 0, x: 2, y: 3, dir: -1 },
    { kind: 'wheel', button: 1, x: 2, y: 3, dir: 1 },
  ]);
});

/* ── keyboard ── */

test('typing then Enter switches the baseline and re-ranks', () => {
  const s = fresh();
  type(s, 'son 5.5 med');
  handleKey(s, 'enter');
  assert.equal(s.baseline, 'Claude Sonnet 5.5 · medium');
  assert.equal(s.query, '');
  assert.ok(result(s).ranked.every((e) => e.deltas.aa!.from === 28));
  assert.deepEqual(s.recents, ['Claude Opus 5.5 · low']);
});

test('cost cap steps 5%, clamps at −50 and goes to "any" past +100', () => {
  assert.equal(stepCap(10, 1), 15);
  assert.equal(stepCap(-50, -1), -50);
  assert.equal(stepCap(100, 1), 'any');
  assert.equal(stepCap('any', -1), 100);
  const s = fresh();
  handleKey(s, 'tab'); // filters
  handleKey(s, 'right');
  assert.equal(s.opts.cap, 15);
});

test('roles load with 1-9 outside search', () => {
  const s = fresh();
  handleKey(s, 'tab');
  handleKey(s, '3');
  assert.equal(s.baseline, 'Claude Sonnet 5.5 · high');
});

/* ── bottom search bar ── */

test('search bar: any printable key outside search starts a search; popup opens above the bar', () => {
  const s = fresh();
  handleKey(s, 'tab'); handleKey(s, 'tab'); // table
  assert.equal(s.focus, 'table');
  type(s, 'son 5.6');
  assert.equal(s.focus, 'search');
  assert.equal(s.query, 'son 5.6');
  const ls = lines(s);
  const bar = ls.findIndex((l) => l.startsWith('│ › son 5.6'));
  assert.equal(bar, 41, 'search field sits in the 3-row box above the footer');
  const top = ls.findIndex((l) => l.includes('5 matches'));
  assert.ok(top > 30 && top < bar, 'popup sits above the bar');
  assert.match(ls[top + 1], /● Claude Sonnet 5\.6 · low\s+AA\s+46 @ +\$0\.56\s+Cursor 48\.7% @ +\$0\.75/);
  // click the "medium" match
  click(s, 'Claude Sonnet 5.6 · medium', 0, top);
  assert.equal(s.baseline, 'Claude Sonnet 5.6 · medium');
  assert.equal(s.popup, false);
});

test('search bar: / opens recents and roles, Esc clears and leaves', () => {
  const s = fresh();
  type(s, 'sol med'); handleKey(s, 'enter');
  handleKey(s, 'tab'); handleKey(s, 'tab');
  handleKey(s, '/');
  assert.equal(s.focus, 'search');
  assert.match(lines(s).join('\n'), /recent\s+● Claude Opus 5\.5 · low/);
  type(s, 'x');
  handleKey(s, 'esc');
  assert.equal(s.query, '');
  assert.notEqual(s.focus, 'search');
  // clicking the bar focuses search
  const p = find(s, 'type a model, e.g.');
  handleMouse(s, frame(s), ev('press', p.x, p.y));
  assert.equal(s.focus, 'search');
});

/* ── mouse hit-testing ── */

test('clicking filter chips changes the options', () => {
  const s = fresh();
  click(s, '[+25%]');
  assert.equal(s.opts.cap, 25);
  click(s, '[All]');
  assert.equal(s.opts.scope, 'AOX');
  click(s, '[Cursor]', 0, 3);
  assert.equal(s.opts.rankBy, 'cb');
  click(s, '[+5]');
  assert.equal(s.opts.minGain, 5);
  click(s, '‹');
  assert.equal(s.opts.cap, 20);
  click(s, '›');
  assert.equal(s.opts.cap, 25);
  // weight bar: click the 3rd cell -> 30%
  const p = find(s, 'Capability ');
  handleMouse(s, frame(s), ev('press', p.x + 11 + 2, p.y));
  assert.equal(s.opts.capabilityWeight, 0.3);
});

test('table rows: first click selects (and the chart marks it), second click uses it', () => {
  const s = fresh();
  const p = find(s, '● Sonnet 5.6 · low', 150, 44, 15);
  handleMouse(s, frame(s), ev('press', p.x, p.y));
  assert.equal(s.selected, 'Claude Sonnet 5.6 · low');
  assert.equal(s.focus, 'table');
  assert.match(lines(s).join('\n'), / Sonnet 5\.6 · low /, 'label on the chart');
  handleMouse(s, frame(s), ev('press', p.x, p.y));
  assert.equal(s.baseline, 'Claude Sonnet 5.6 · low');
});

test('top-3 card click selects that model; chart tabs, buttons and wheel work', () => {
  const s = fresh();
  click(s, 'GPT-6.2 Sol · high');
  assert.equal(s.selected, 'GPT-6.2 Sol · high');
  click(s, '─ Cursor ─', 1, 15);
  assert.equal(s.chart, 'cb');
  click(s, '[+]');
  assert.ok(s.view && s.view.x1 - s.view.x0 < 3);
  click(s, '[reset]');
  assert.equal(s.view, null);
  const p = find(s, '◆ You');
  handleMouse(s, frame(s), ev('wheel', p.x, p.y, -1));
  assert.ok(s.view, 'wheel up over the chart zooms in');
  // wheel over the table scrolls when it has more rows than fit
  s.focus = 'table';
  handleKey(s, 'x');
  assert.equal(s.showAll, true);
  const t = find(s, 'Opus 5.5 · low', 150, 44, 15);
  handleMouse(s, frame(s), ev('wheel', t.x, t.y + 3, 1));
  assert.equal(s.scroll, 3);
});

test('clicking "You" on the chart shows which model you are on; clicking again hides it', () => {
  const s = fresh();
  const p = find(s, '◆ You');
  handleMouse(s, frame(s), ev('press', p.x + 3, p.y));
  assert.equal(s.selected, 'Claude Opus 5.5 · low');
  assert.match(lines(s).join('\n'), /You: Opus 5\.5 · low/);
  const q = find(s, 'You: Opus');
  handleMouse(s, frame(s), ev('press', q.x + 2, q.y));
  assert.equal(s.selected, null);
});

/* ── bug fix: baseline missing a source ── */

test('Luna max + Both: notice, "Both→AA" chip, ranking by AA', () => {
  const s = fresh('GPT-6 Luna · max', { cap: 15, scope: 'AOX' });
  const out = lines(s).join('\n');
  assert.match(out, /ⓘ Your model isn't in CursorBench, so ranking uses Artificial Analysis only/);
  assert.match(out, /Both→AA/);
  assert.match(out, /1st ─ ● Muse Ember 1\.1 · max/);
  assert.match(out, /2nd ─ ● GPT-6\.1 Terra · high/);
});

test('empty state names the blocker; the fix applies by click or Enter', () => {
  const s = fresh('GPT-6 Luna · max', { cap: 0 });
  const out = lines(s).join('\n');
  assert.match(out, /models score higher but cost more than/);
  assert.match(out, /Try \+15%/);
  click(s, ' Try +15% ');
  assert.equal(s.opts.cap, 15);
  const k = fresh('GPT-6 Luna · max', { cap: 0 });
  handleKey(k, 'enter');
  assert.equal(k.opts.cap, 15);
});

/* ── saved roles ── */

test('S saves the current model to a role; n creates a new one', () => {
  const saved: Record<string, string>[] = [];
  const s = fresh('GPT-6.2 Sol · medium');
  s.saveRoles = (r) => { saved.push({ ...r }); return '/x/model-upgrade.config.json'; };
  handleKey(s, 'tab');
  handleKey(s, 'S');
  assert.match(lines(s).join('\n'), /Save GPT-6\.2 Sol · medium as a role/);
  handleKey(s, '2');
  assert.equal(s.roles.reviewer, 'GPT-6.2 Sol · medium');
  assert.match(lines(s).join('\n'), /● GPT-6\.2 Sol · medium\s+reviewer/);
  handleKey(s, 'S'); handleKey(s, 'n');
  type(s, 'Planner'); handleKey(s, 'enter');
  assert.equal(s.roles.planner, 'GPT-6.2 Sol · medium');
  assert.equal(saved.length, 2);
  // the ★ button and Ctrl+S (even while typing in search) open the same prompt
  click(s, '★ Save as role');
  assert.deepEqual(s.prompt, { kind: 'save' });
  handleKey(s, 'esc');
  type(s, 'luna max'); handleKey(s, 'down'); handleKey(s, 'enter');
  assert.equal(s.baseline, 'GPT-6 Luna · max');
  handleKey(s, 'ctrl-s');
  assert.deepEqual(s.prompt, { kind: 'save' });
  click(s, '[3 coder]', 1, 30);
  assert.equal(s.roles.coder, 'GPT-6 Luna · max');
  assert.equal(s.prompt, null);
  // d removes a role
  handleKey(s, 'ctrl-s'); handleKey(s, 'd');
  assert.match(lines(s).join('\n'), /Remove a role/);
  handleKey(s, '4');
  assert.equal('planner' in s.roles, false);
  assert.deepEqual(Object.keys(s.roles), ['orchestrator', 'reviewer', 'coder']);
});

/* ── layout ── */

test('frame renders at 150×44, 120×36, 100×30 and says when too small', () => {
  const big = lines(fresh()).join('\n');
  assert.match(big, /1st ─ ● GPT-6\.2 Sol · medium/);
  assert.match(big, /Best Anthropic {2}#4 Claude Sonnet 5\.6 · medium/);
  assert.match(big, /◆ You/, 'chart beside the table');
  const mid = lines(fresh(), 120, 36).join('\n');
  assert.doesNotMatch(mid, /◆ You/, 'chart hidden at 120');
  assert.match(mid, /g chart/);
  const s = fresh(); handleKey(s, 'tab'); handleKey(s, 'g');
  assert.match(lines(s, 120, 36).join('\n'), /◆ You/, 'g shows it');
  assert.match(lines(fresh(), 100, 30).join('\n'), /1st {2}● GPT-6\.2 Sol · medium/);
  assert.match(lines(fresh(), 60, 20).join('\n'), /Terminal too small/);
  for (const [w, h] of [[150, 44], [120, 36], [100, 30], [80, 24]]) {
    for (const l of lines(fresh(), w, h)) assert.ok([...l].length <= w, `line fits in ${w}`);
  }
});

/** Indices of every occurrence of ch in a line. */
const at = (l: string, ch: string) => [...l].flatMap((c, i) => (c === ch ? [i] : []));

test('alignment at 150×44: arrows and decimal points line up in cards and table', () => {
  const ls = lines(fresh());
  // cards: 4 metric rows under the summary row
  const cardTop = ls.findIndex((l) => l.includes('1st ─'));
  const metric = ls.slice(cardTop + 2, cardTop + 6);
  const arrows = metric.map((l) => at(l, '→'));
  assert.equal(arrows[0].length, 3, 'one arrow per card');
  for (const a of arrows) assert.deepEqual(a, arrows[0]);
  assert.deepEqual(at(metric[1], '.'), at(metric[3], '.'), 'AA cost and Cursor cost decimals');
  // table: ranked rows 1st..#6
  const end = ls.find((l) => l.includes('│ 1st ●'))!.indexOf('│ │') + 1; // table's right border
  const rows = ls.filter((l) => /│ (1st|2nd|3rd| #\d) ●/.test(l)).map((l) => [...l].slice(0, end).join(''));
  assert.equal(rows.length, 7);
  for (const r of rows) {
    assert.deepEqual(at(r, '→'), at(rows[0], '→'));
    const nums = (l: string) => at(l, '.').filter((i) => i >= at(rows[0], '│')[1] - 6); // from the Value column on (names contain dots)
    assert.deepEqual(nums(r), nums(rows[0]));
    assert.deepEqual(at(r, '│'), at(rows[0], '│'));
  }
});

test('the chart panel keeps the same position and width whatever model, role or table view you pick', () => {
  for (const [w, h] of [[200, 50], [150, 44]]) {
    const spots = new Set<string>();
    for (const base of ['Claude Opus 5.5 · low', 'Claude Sonnet 5.6 · low', 'GPT-6 Luna · max', 'Claude Opus 5.6 · max']) {
      for (const showAll of [false, true]) {
        const s = fresh(base);
        s.showAll = showAll;
        const ls = lines(s, w, h);
        const row = ls.find((l) => /╭─ (Blend|AA|Cursor)/.test(l.slice(60)))!;
        const x = row.search(/╭─ (Blend|AA|Cursor)/);
        spots.add(`${x}-${row.lastIndexOf('╮')}`);
      }
    }
    assert.equal(spots.size, 1, `chart moved at ${w}×${h}: ${[...spots].join(', ')}`);
  }
});
