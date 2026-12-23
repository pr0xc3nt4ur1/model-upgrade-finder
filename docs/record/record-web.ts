// Records the README GIFs of the web app: starts its server on the snapshot data and example roles, drives a
// headless browser with a visible pointer and captions, records video, and converts each scene to a GIF.
//   node docs/record/record-web.ts [scene ...]      (needs Playwright + ffmpeg; see docs/record/README.md)
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPlaywright, MEDIA, ROOT } from './lib.ts';

const PORT = 5193;
const URL_ = `http://127.0.0.1:${PORT}/`;
const VIEW = { width: 1440, height: 900 };

const tmp = mkdtempSync(join(tmpdir(), 'mu-rec-'));
copyFileSync(join(ROOT, 'docs/record/dataset.json'), join(tmp, 'dataset.json'));
copyFileSync(join(ROOT, 'model-upgrade-cli/model-upgrade.config.example.json'), join(tmp, 'config.json'));

const server = spawn(process.execPath, ['server/index.ts', '--dev'], {
  cwd: join(ROOT, 'model-upgrade-web'),
  env: { ...process.env, PORT: String(PORT), MODEL_UPGRADE_HOME: tmp, MODEL_UPGRADE_CONFIG: join(tmp, 'config.json') },
  stdio: 'ignore',
});
for (let i = 0; i < 100; i++) { try { if ((await fetch(URL_)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }

// A visible pointer and a caption bar, injected into the page (headless video shows neither).
const OVERLAY = `
addEventListener('DOMContentLoaded', () => {
  const p = document.createElement('div');
  p.id = '__ptr';
  p.innerHTML = '<svg width="24" height="28" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.6 15.2 L17 15.2 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  p.style.cssText = 'position:fixed;left:-50px;top:-50px;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));transition:transform .12s';
  document.body.appendChild(p);
  addEventListener('mousemove', (e) => { p.style.left = e.clientX - 3 + 'px'; p.style.top = e.clientY - 2 + 'px'; }, true);
  addEventListener('mousedown', () => { p.style.transform = 'scale(.85)'; }, true);
  addEventListener('mouseup', () => { p.style.transform = ''; }, true);
  const c = document.createElement('div');
  c.id = '__cap';
  c.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483646;background:rgba(17,19,24,.92);color:#fff;font:600 17px/1.3 -apple-system,BlinkMacSystemFont,sans-serif;padding:10px 18px;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.25);pointer-events:none;max-width:80%;text-align:center;opacity:0;transition:opacity .25s';
  document.body.appendChild(c);
});`;

type Page = import('playwright').Page;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function caption(page: Page, text: string) {
  await page.evaluate((t) => { const c = document.getElementById('__cap')!; c.textContent = t; c.style.opacity = t ? '1' : '0'; c.style.visibility = t ? 'visible' : 'hidden'; }, text);
}
async function moveTo(page: Page, sel: string, opts: { x?: number; y?: number } = {}) {
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  await page.mouse.move(b.x + (opts.x ?? b.width / 2), b.y + (opts.y ?? b.height / 2), { steps: 18 });
  return b;
}
async function click(page: Page, sel: string, hold = 900) {
  await moveTo(page, sel);
  await wait(250);
  await page.mouse.down(); await wait(90); await page.mouse.up();
  await wait(hold);
}
async function type(page: Page, sel: string, text: string, hold = 900) {
  await click(page, sel, 200);
  await page.locator(sel).pressSequentially(text, { delay: 120 });
  await wait(hold);
}
async function drag(page: Page, sel: string, toFrac: number, hold = 1200) {
  const b = await moveTo(page, sel, {});
  const y = b.y + b.height / 2;
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * toFrac, y, { steps: 30 });
  await page.mouse.up();
  await wait(hold);
}
async function scrollTo(page: Page, sel: string, hold = 700) {
  await page.evaluate((s) => document.querySelector(s)!.scrollIntoView({ behavior: 'smooth', block: 'start' }), sel);
  await wait(hold);
}

interface Scene { file: string; title: string; run: (page: Page) => Promise<void> }

const SCENES: Scene[] = [
  {
    file: 'web-overview.gif', title: 'Overview',
    run: async (p) => {
      await caption(p, 'Pick the model you use today. The top 3 replacements appear instantly.');
      await wait(2400);
      await type(p, '#model-q', 'son 5.5 hi', 600);
      await click(p, '#opt-0', 2200);
      await caption(p, 'Allow 25% more cost per task: the ranking updates as you click');
      await click(p, '[data-set="cap"][data-val="25"]', 2200);
      await caption(p, 'The chart shows where you are, and arrows point at the best pick per vendor');
      await scrollTo(p, '#chart-frame', 2800);
      await caption(p, 'The full ranking, with exactly how many points you gain and what it costs');
      await scrollTo(p, '#rank-h', 2800);
    },
  },
  {
    file: 'web-filters.gif', title: 'Filters and weights',
    run: async (p) => {
      await caption(p, 'Drag the cost cap: from cheaper-only to double the cost');
      await drag(p, '#cap-range', 0.15, 1400);
      await drag(p, '#cap-range', 0.5, 1600);
      await caption(p, 'Rank Anthropic only, OpenAI only, or both');
      await click(p, '[data-set="scope"][data-val=\'"A"\']', 1700);
      await click(p, '[data-set="scope"][data-val=\'"O"\']', 1700);
      await click(p, '[data-set="scope"][data-val=\'"AO"\']', 1200);
      await caption(p, 'Favour capability or savings, and weigh the two benchmarks');
      await drag(p, '#w-range', 0.3, 1800);
      await drag(p, '#w-range', 0.7, 1500);
    },
  },
  {
    file: 'web-chart.gif', title: 'Chart',
    run: async (p) => {
      await scrollTo(p, '#chart-frame', 600);
      await caption(p, 'Your model is "You". Arrows point at the best Anthropic and OpenAI picks.');
      await wait(2200);
      await caption(p, 'Zoom with the buttons or the scroll wheel; drag to pan');
      await click(p, '#zoom-in', 700); await click(p, '#zoom-in', 1100);
      await moveTo(p, '#chart', { x: 400, y: 260 });
      await p.mouse.down(); await p.mouse.move(520, 380, { steps: 20 }); await p.mouse.up(); await wait(900);
      await caption(p, '"Fit to my options" frames you and the top picks');
      await click(p, '#fit', 1800);
      await caption(p, 'Switch between Artificial Analysis and CursorBench');
      await click(p, '[data-set="chart"][data-val=\'"cb"\']', 1900);
      await click(p, '[data-set="chart"][data-val=\'"aa"\']', 1500);
    },
  },
  {
    file: 'web-roles.gif', title: 'Roles',
    run: async (p) => {
      await caption(p, 'Saved roles: one click loads the model each agent uses');
      await click(p, '#roles .role >> nth=1', 1600);
      await click(p, '#roles .role >> nth=2', 1600);
      await click(p, '#roles .role >> nth=0', 1300);
      await caption(p, 'Found a better model? Save it as a role, or add a new one');
      await type(p, '#model-q', 'gpt 6.2 sol med', 500);
      await click(p, '#opt-0', 1300);
      await click(p, '[data-save-open]', 1300);
      await type(p, 'input[name="role"]', 'advisor', 500);
      await p.keyboard.press('Enter');
      await wait(2600);
    },
  },
];

function videoToGif(video: string, out: string, skip: number) {
  const r = spawnSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-ss', skip.toFixed(2), '-i', video,
    '-vf', 'fps=10,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    '-loop', '0', out,
  ], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg failed');
  console.log(`  ${out.slice(ROOT.length)}  ${Math.round(statSync(out).size / 1024)} KB`);
}

const want = process.argv.slice(2);
const { chromium } = await loadPlaywright();
const browser = await chromium.launch();
try {
  for (const s of SCENES) {
    if (want.length && !want.some((w) => s.file.includes(w))) continue;
    console.log(s.title);
    const vdir = join(tmp, 'video-' + s.file);
    const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, recordVideo: { dir: vdir, size: VIEW } });
    await ctx.addInitScript(OVERLAY);
    // Never hit the live sites while recording: a refresh just returns the snapshot.
    await ctx.route('**/api/refresh', async (route) => {
      const data = await (await fetch(URL_ + 'api/data')).json();
      await route.fulfill({ json: { ...data, outcomes: [] } });
    });
    const page = await ctx.newPage();
    const t0 = Date.now();
    await page.goto(URL_);
    await page.waitForSelector('#podium *');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(VIEW.width * 0.55, VIEW.height * 0.45);
    await wait(500);
    const skip = (Date.now() - t0) / 1000;
    await s.run(page);
    await caption(page, '');
    await wait(500);
    await ctx.close();
    const video = join(vdir, readdirSync(vdir).find((f) => f.endsWith('.webm'))!);
    videoToGif(video, join(MEDIA, s.file), skip);
  }
} finally {
  await browser.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
