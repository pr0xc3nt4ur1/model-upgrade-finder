// Records the README GIFs of the terminal app. It drives the real app state and renderer (no TTY), draws each
// frame as a terminal window in a headless browser, and assembles the PNGs into GIFs with ffmpeg.
//   node docs/record/record-tui.ts [scene ...]      (needs Playwright + ffmpeg; see docs/record/README.md)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveModel } from '../../model-upgrade-cli/src/core/search.ts';
import type { Loaded } from '../../model-upgrade-cli/src/data/store.ts';
import { DARK } from '../../model-upgrade-cli/src/render/theme.ts';
import { renderFrame } from '../../model-upgrade-cli/src/tui/frame.ts';
import { handleKey, initialState, type State } from '../../model-upgrade-cli/src/tui/state.ts';
import { esc, framesToGif, loadPlaywright, MEDIA, ROOT, type Frame } from './lib.ts';

const W = 176, H = 40;
const FONT = 12, LH = 15;

const dataset = JSON.parse(readFileSync(join(ROOT, 'docs/record/dataset.json'), 'utf8'));
const example = JSON.parse(readFileSync(join(ROOT, 'model-upgrade-cli/model-upgrade.config.example.json'), 'utf8'));
// Freeze the clock a few minutes after the snapshot so "last refreshed" text is stable.
const NOW = Date.parse(dataset.fetchedAt) + 3 * 60_000;
Date.now = () => NOW;

type Step =
  | { caption: string }
  | { type: string; label?: string; hold?: number }
  | { key: string; label?: string; hold?: number; times?: number }
  | { click: string; nth?: number; dx?: number; label?: string; hold?: number; on?: string }
  | { hold: number };

interface Scene { file: string; title: string; base: string; opts?: Record<string, unknown>; steps: Step[] }

const KEY_LABEL: Record<string, string> = {
  tab: 'Tab', 'shift-tab': '⇧ Tab', enter: '↵ Enter', esc: 'Esc', up: '↑', down: '↓', left: '←', right: '→',
  backspace: '⌫', 'ctrl-s': '⌃ S', 'ctrl-u': '⌃ U', ' ': 'Space',
};

const SCENES: Scene[] = [
  {
    file: 'tui-overview.gif', title: 'Overview', base: 'Claude Opus 5.5 · low',
    steps: [
      { caption: 'Your model today: Claude Opus 5.5 · low. The top 3 replacements are ranked for you.' },
      { hold: 2600 },
      { caption: 'Click a model in the ranking to find it on the chart' },
      { click: 'Claude Sonnet 5.6 · medium', hold: 1800 },
      { caption: 'Allow up to 25% more cost per task: the ranking updates instantly' },
      { click: '+25%', hold: 2200 },
      { caption: 'Switch the chart to CursorBench' },
      { click: 'Cursor', on: 'Intelligence vs', nth: -1, hold: 2000 },
      { caption: 'Type anywhere to check another model. Short forms work.' },
      { type: 'son 5.5 hi', hold: 1300 },
      { key: 'enter', hold: 2600 },
    ],
  },
  {
    file: 'tui-search.gif', title: 'Search', base: 'Claude Opus 5.5 · low',
    steps: [
      { caption: 'Start typing anywhere: the search bar at the bottom is always there' },
      { type: 'gpt sol', hold: 1400 },
      { caption: 'Matches show their scores and costs. ↑/↓ to pick, Enter to use.' },
      { key: 'down', hold: 500 }, { key: 'down', hold: 500 }, { key: 'down', hold: 900 },
      { key: 'enter', hold: 2200 },
      { caption: 'Short forms work: "son 5.6 med" finds Claude Sonnet 5.6 · medium' },
      { type: 'son 5.6 med', hold: 1300 },
      { key: 'enter', hold: 2600 },
    ],
  },
  {
    file: 'tui-filters.gif', title: 'Filters and weights', base: 'Claude Opus 5.5 · low',
    steps: [
      { caption: 'Cost cap: how much more per task you will accept' },
      { click: 'same', hold: 1600 },
      { click: '+10%', hold: 1400 },
      { click: '+50%', hold: 1800 },
      { caption: 'Vendors: Anthropic only, OpenAI only, or both' },
      { click: 'Anthropic', nth: 0, hold: 1800 },
      { click: 'OpenAI', nth: 0, hold: 1800 },
      { click: 'A+O', hold: 1400 },
      { caption: 'Weights: favour capability or savings. Watch the ranking re-order.' },
      { key: 'tab', label: 'Tab', hold: 400 },
      { key: 'down', hold: 300, times: 4 },
      { key: 'left', hold: 1000 }, { key: 'left', hold: 1000 }, { key: 'left', hold: 1800 },
      { key: 'right', hold: 600 }, { key: 'right', hold: 600 }, { key: 'right', hold: 1600 },
    ],
  },
  {
    file: 'tui-roles.gif', title: 'Roles', base: 'Claude Opus 5.5 · low',
    steps: [
      { caption: 'Save the model each of your agents uses as a role. Click a role (or press 1–9) to load it.' },
      { click: '2 reviewer', hold: 1800 }, { click: '3 coder', hold: 1800 }, { click: '1 orchestrator', hold: 1800 },
      { caption: 'Found a better one? Ctrl+S saves the current model as a new role' },
      { type: 'gpt 6.2 sol med', hold: 900 },
      { key: 'enter', hold: 1500 },
      { key: 'ctrl-s', hold: 1600 },
      { key: 'n', hold: 900 },
      { type: 'advisor', hold: 700 },
      { key: 'enter', hold: 2800 },
    ],
  },
  {
    file: 'tui-chart.gif', title: 'Chart', base: 'Claude Opus 5.5 · low',
    steps: [
      { caption: 'Arrows point at the best pick from each vendor. ◆ is your model.' },
      { hold: 2200 },
      { caption: 'Click "You" to see which model you are on' },
      { click: 'You', nth: -1, hold: 2000 },
      { caption: 'Zoom with + / − or the mouse wheel; arrows pan; f fits the top picks' },
      { key: 'tab', hold: 300 }, { key: 'tab', hold: 300 }, { key: 'tab', hold: 600 },
      { key: '+', hold: 1000 }, { key: '+', hold: 1200 },
      { key: 'left', hold: 500 }, { key: 'left', hold: 900 },
      { key: '-', hold: 900 }, { key: '-', hold: 900 },
      { key: 'f', hold: 2000 },
      { caption: 'Switch between Artificial Analysis and CursorBench' },
      { key: 'c', hold: 1800 }, { key: 'a', hold: 1800 },
    ],
  },
];

function cellsOf(st: State) {
  const { screen } = renderFrame(st, W, H, DARK);
  return screen;
}

/** Finds text on screen; returns its centre cell. nth = which occurrence (negative counts from the end). */
function find(st: State, text: string, nth = 0, on?: string): [number, number] {
  const lines = cellsOf(st).toLines('none');
  const hits: [number, number][] = [];
  lines.forEach((l, y) => { if (on && !l.includes(on)) return; let i = l.indexOf(text); while (i >= 0) { hits.push([i + Math.floor(text.length / 2), y]); i = l.indexOf(text, i + 1); } });
  const h = hits.at(nth);
  if (!h) throw new Error(`"${text}" is not on screen`);
  return h;
}

function html(st: State, caption: string, keycap: string | null, pointer: [number, number] | null): string {
  const screen = cellsOf(st);
  let rows = '';
  for (const row of screen.cells) {
    let line = '', run = '', runStyle = '';
    const flush = () => { if (run) line += `<span style="${runStyle}">${esc(run)}</span>`; run = ''; };
    for (const c of row) {
      const s = c.s;
      const fg = s.fg ?? DARK.fg;
      const style = `color:${fg};${s.bg ? `background:${s.bg};` : ''}${s.bold ? 'font-weight:700;' : ''}${s.dim ? 'opacity:.6;' : ''}${s.underline ? 'text-decoration:underline;' : ''}`;
      const wide = c.ch.charCodeAt(0) > 0x7e;
      if (wide) { flush(); line += `<span class="g" style="${style}">${esc(c.ch)}</span>`; continue; }
      if (style !== runStyle) { flush(); runStyle = style; }
      run += c.ch;
    }
    flush();
    rows += `<div class="r">${line}</div>`;
  }
  const ptr = pointer
    ? `<svg class="ptr" style="left:${12 + pointer[0] * CW + CW / 2}px;top:${10 + pointer[1] * LH + LH / 2}px" width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.6 15.2 L17 15.2 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#0b0d12;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    .stage{padding:18px 22px 22px;display:inline-block}
    .cap{color:#e8eaee;font-size:17px;font-weight:600;height:26px;margin:0 0 12px 2px;letter-spacing:.1px}
    .cap b{display:inline-block;background:#2350d8;color:#fff;border-radius:6px;padding:1px 8px;margin-right:10px;font-size:13px;vertical-align:2px}
    .win{background:#11141b;border:1px solid #2a2f3a;border-radius:10px;box-shadow:0 12px 40px rgba(0,0,0,.45);overflow:hidden;position:relative}
    .bar{height:30px;background:#1a1e27;border-bottom:1px solid #262b35;display:flex;align-items:center;padding:0 12px;gap:8px}
    .dot{width:12px;height:12px;border-radius:50%}
    .ttl{color:#8b92a0;font-size:12.5px;margin-left:auto;margin-right:auto;transform:translateX(-30px)}
    .term{position:relative;padding:10px 12px;font:${FONT}px/${LH}px Menlo,"SF Mono",monospace;white-space:pre}
    .r{height:${LH}px}
    .g{display:inline-block;width:1ch;text-align:center;overflow:visible}
    .ptr{position:absolute;margin:-3px 0 0 -3px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
    .key{position:absolute;right:16px;bottom:14px;background:#f2f3f5;color:#111318;border-radius:8px;padding:6px 14px;font:700 18px/1 -apple-system,sans-serif;box-shadow:0 3px 0 #9aa0aa,0 8px 24px rgba(0,0,0,.5)}
  </style></head><body><div class="stage" id="stage">
    <div class="cap">${caption ? `${esc(caption)}` : ''}</div>
    <div class="win"><div class="bar"><span class="dot" style="background:#ff5f57"></span><span class="dot" style="background:#febc2e"></span><span class="dot" style="background:#28c840"></span><span class="ttl">model-upgrade</span></div>
    <div class="term">${rows}${ptr}</div>${keycap ? `<div class="key">${esc(keycap)}</div>` : ''}</div>
  </div></body></html>`;
}

let CW = 7.2; // measured below

async function record(scene: Scene, page: import('playwright').Page) {
  const data: Loaded = { dataset, origin: 'cache' };
  const roles = { ...example.roles };
  const st = initialState(data, roles, resolveModel(dataset.models, scene.base)!.name, { ...example.defaults, ...scene.opts });
  st.saveRoles = () => 'model-upgrade.config.json';
  const frames: Frame[] = [];
  let caption = '';
  const shot = async (ms: number, keycap: string | null = null, pointer: [number, number] | null = null) => {
    await page.setContent(html(st, caption, keycap, pointer));
    frames.push({ png: await page.locator('#stage').screenshot(), ms });
  };
  for (const step of scene.steps) {
    if ('caption' in step) { caption = step.caption; continue; }
    if ('type' in step) {
      for (const ch of step.type) { handleKey(st, ch); await shot(95, step.label ?? null); }
      await shot(step.hold ?? 900);
    } else if ('key' in step) {
      for (let i = 0; i < (step.times ?? 1); i++) { handleKey(st, step.key); await shot(step.hold ?? 900, step.label ?? KEY_LABEL[step.key] ?? step.key); }
    } else if ('click' in step) {
      const [x, y] = find(st, step.click, step.nth ?? 0, step.on);
      const cx = x + (step.dx ?? 0);
      await shot(450, null, [cx, y]);
      cellsOf(st).hit(cx, y)?.click?.({ kind: 'press', button: 0, x: cx, y });
      await shot(step.hold ?? 900, step.label ?? 'click', [cx, y]);
    } else {
      await shot(step.hold);
    }
  }
  await shot(1200);
  framesToGif(frames, join(MEDIA, scene.file));
}

const want = process.argv.slice(2);
const { chromium } = await loadPlaywright();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
await page.setContent(`<span id="m" style="font:${FONT}px Menlo,monospace">${'x'.repeat(100)}</span>`);
CW = (await page.locator('#m').boundingBox())!.width / 100;
for (const s of SCENES) if (!want.length || want.some((w) => s.file.includes(w))) { console.log(s.title); await record(s, page); }
await browser.close();
