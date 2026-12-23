// Renders one frame of the interactive app as plain text (no TTY needed). Usage:
//   node scripts/frame.ts [cols] [rows] [steps...]
// Steps: a key name (tab, down, enter, esc, ...) or a single character,
//   type:<text>        type text (e.g. "type:son 5.6")
//   click:<x>,<y>      left click at a 0-based cell
//   base:<model name>  start from this baseline
//   opt:<key>=<value>  set a rank option (cap=15, scope=AOX, rankBy=both, minGain=3)
import { loadConfig } from '../src/config.ts';
import { resolveModel } from '../src/core/search.ts';
import { loadDataset } from '../src/data/store.ts';
import { DARK } from '../src/render/theme.ts';
import { renderFrame } from '../src/tui/frame.ts';
import { handleKey, initialState } from '../src/tui/state.ts';

const [w = '150', h = '44', ...steps] = process.argv.slice(2);
const W = Number(w), H = Number(h);
const cfg = loadConfig();
const data = loadDataset();
const base = resolveModel(data.dataset.models, Object.values(cfg.roles)[0])!;
const st = initialState(data, cfg.roles, base.name, { ...cfg.defaults });
for (const step of steps) {
  if (step.startsWith('type:')) for (const ch of step.slice(5)) handleKey(st, ch);
  else if (step.startsWith('base:')) st.baseline = resolveModel(data.dataset.models, step.slice(5))!.name;
  else if (step.startsWith('opt:')) {
    const [k, v] = step.slice(4).split('=');
    (st.opts as unknown as Record<string, unknown>)[k] = /^-?[\d.]+$/.test(v) ? Number(v) : v;
  } else if (step.startsWith('click:')) {
    const [x, y] = step.slice(6).split(',').map(Number);
    const { screen } = renderFrame(st, W, H, DARK);
    screen.hit(x, y)?.click?.({ kind: 'press', button: 0, x, y });
  } else handleKey(st, step === 'space' ? ' ' : step);
}
const { screen } = renderFrame(st, W, H, DARK);
console.log(screen.toLines('none').join('\n'));
