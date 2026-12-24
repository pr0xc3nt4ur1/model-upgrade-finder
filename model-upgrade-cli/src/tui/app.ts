import { detectColorMode, type MouseEv, type Screen } from '../render/screen.ts';
import type { Theme } from '../render/theme.ts';
import { pan } from '../render/chart.ts';
import { loadDataset, saveDataset } from '../data/store.ts';
import { refresh } from '../data/refresh.ts';
import { renderFrame } from './frame.ts';
import { handleKey, type State, chartKey } from './state.ts';

const KEYMAP: Record<string, string> = {
  '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left',
  '\x1bOA': 'up', '\x1bOB': 'down', '\x1bOC': 'right', '\x1bOD': 'left',
  '\x1b[5~': 'pgup', '\x1b[6~': 'pgdn', '\x1b[Z': 'shift-tab',
  '\t': 'tab', '\r': 'enter', '\n': 'enter', '\x7f': 'backspace', '\b': 'backspace',
  '\x1b': 'esc', '\x03': 'ctrl-c', '\x15': 'ctrl-u', '\x13': 'ctrl-s', '\x04': 'ctrl-c',
};

/** SGR mouse: ESC [ < b ; x ; y (M press/drag/wheel | m release), 1-based coordinates. */
function parseMouse(b: number, x: number, y: number, final: string): MouseEv {
  const pos = { x: x - 1, y: y - 1, button: b & 3 };
  if (b & 64) return { kind: 'wheel', ...pos, dir: b & 1 ? 1 : -1 };
  if (final === 'm') return { kind: 'release', ...pos };
  if (b & 32) return { kind: 'drag', ...pos };
  return { kind: 'press', ...pos };
}

/** Splits a stdin chunk into key names and mouse events (handles pastes and escape sequences). */
export function parseKeys(chunk: string): (string | MouseEv)[] {
  const out: (string | MouseEv)[] = [];
  for (const m of chunk.matchAll(/\x1b\[<(\d+);(\d+);(\d+)([Mm])|\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Za-z]|[\s\S]/gu)) {
    if (m[1] !== undefined) { out.push(parseMouse(Number(m[1]), Number(m[2]), Number(m[3]), m[4])); continue; }
    const k = KEYMAP[m[0]];
    if (k) out.push(k);
    else if (!m[0].startsWith('\x1b') && m[0] >= ' ') out.push(m[0]);
  }
  return out;
}

/** Applies a mouse event to the last drawn frame. */
export function handleMouse(st: State, screen: Screen, ev: MouseEv) {
  if (ev.kind === 'release') { st.drag = null; return; }
  if (ev.kind === 'drag') {
    const d = st.drag;
    if (d) st.view = pan(d.view, chartKey(st), -(ev.x - d.sx) / Math.max(1, d.pw), (ev.y - d.sy) / Math.max(1, d.ph));
    return;
  }
  if (ev.kind === 'wheel') { screen.hit(ev.x, ev.y, 'wheel')?.wheel?.(ev); return; }
  if (ev.button !== 0) return;
  if (st.help) { st.help = false; return; }
  const r = screen.hit(ev.x, ev.y, 'click');
  // a click outside the popup closes it
  if (st.popup && !(r?.id?.startsWith('match:') || r?.id === 'search' || r?.id === 'block')) st.popup = false;
  if (st.prompt && !r) st.prompt = null;
  r?.click?.(ev);
}

const MOUSE_ON = '\x1b[?1000h\x1b[?1002h\x1b[?1006h';
const MOUSE_OFF = '\x1b[?1006l\x1b[?1002l\x1b[?1000l';

export async function runTui(state: State, theme: Theme, opts: { dataFile?: string } = {}): Promise<void> {
  const { stdin, stdout } = process;
  const mode = detectColorMode(stdout);
  let tableVisible = 10;
  let last: Screen | null = null;

  const draw = () => {
    const W = stdout.columns || 150, H = stdout.rows || 44;
    const { screen, info } = renderFrame(state, W, H, theme);
    tableVisible = info.tableVisible;
    last = screen;
    stdout.write('\x1b[?2026h' + screen.toAnsi(mode) + '\x1b[?2026l');
  };

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    stdout.write(MOUSE_OFF + '\x1b[0m\x1b[?25h\x1b[?1049l');
    if (stdin.isTTY) stdin.setRawMode(false);
    stdin.pause();
  };
  // the terminal must come back even on a crash or a kill
  const onExit = () => restore();
  const onSignal = () => { restore(); process.exit(130); };
  const onCrash = (e: unknown) => { restore(); process.stderr.write(`model-upgrade: ${(e as Error)?.stack ?? e}\n`); process.exit(1); };
  process.once('exit', onExit);
  process.once('SIGTERM', onSignal);
  process.once('SIGHUP', onSignal);
  process.once('uncaughtException', onCrash);
  process.once('unhandledRejection', onCrash);

  stdout.write('\x1b[?1049h\x1b[?25l\x1b[2J' + MOUSE_ON);
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();

  // Auto-refresh: once at start, then every AUTO_MIN minutes (MODEL_UPGRADE_AUTO_REFRESH=0 turns it off).
  // Auto runs stay quiet: a failure is shown once, not every 5 minutes.
  let lastAutoError = '';
  const startRefresh = async (auto = false) => {
    if (state.refreshing) return;
    state.refreshing = true;
    if (!auto) state.status = { text: 'refreshing from Artificial Analysis and CursorBench…', kind: 'info' };
    draw();
    const before = state.status;
    try {
      const { dataset, reports, changed } = await refresh(state.data.dataset, { apiKey: process.env.AA_API_KEY });
      // Playwright missing is a setup choice, not a failure: CursorBench simply stays on its sample figures.
      const needsSetup = (r: { ok: boolean; error?: string }) => !r.ok && /Playwright not installed/i.test(r.error ?? '');
      const setup = reports.some(needsSetup);
      const failed = reports.filter((r) => !r.ok && !needsSetup(r));
      const unmatched = reports.reduce((n, r) => n + r.unmatched.length, 0);
      if (changed) {
        saveDataset(dataset);
        state.data = loadDataset(opts.dataFile);
      }
      const ok = reports.filter((r) => r.ok).map((r) => `${r.source.toUpperCase()} ${r.matched} matched${r.added.length ? ` + ${r.added.length} new` : ''}`).join(', ');
      const bad = failed.map((r) => `${r.source.toUpperCase()} failed: ${r.error}`).join('; ');
      const note = setup ? ' · CursorBench stays on sample figures (needs Playwright)' : '';
      state.status = changed
        ? { text: `updated: ${ok}${unmatched ? `, ${unmatched} unmatched names (run model-upgrade refresh to list)` : ''}${bad ? `; ${bad}` : ''}${note}`, kind: failed.length ? 'error' : 'info' }
        : failed.length
          ? { text: `refresh failed, still using ${state.data.origin === 'sample' ? 'sample' : 'cached'} data. ${bad}${note}`, kind: 'error' }
          : { text: `nothing new${note}`, kind: 'info' };
      // automatic refreshes say nothing unless something actually failed
      if (auto && !failed.length) state.status = before;
    } catch (e) {
      state.status = { text: `refresh failed: ${(e as Error).message}`, kind: 'error' };
    } finally {
      state.refreshing = false;
      state.lastRefresh = Date.now();
      if (auto && state.status && state.status !== before) {
        if (state.status.kind === 'error') {
          if (state.status.text === lastAutoError) state.status = before;
          else lastAutoError = state.status.text;
        } else lastAutoError = '';
      }
      draw();
    }
  };
  const autoMin = Number(process.env.MODEL_UPGRADE_AUTO_REFRESH ?? 5);
  state.autoMin = autoMin > 0 ? autoMin : 0;
  const timer = state.autoMin ? setInterval(() => { void startRefresh(true); }, state.autoMin * 60_000) : null;
  if (state.autoMin) void startRefresh(true);

  await new Promise<void>((resolve) => {
    const onData = (chunk: string) => {
      let redraw = false;
      for (const ev of parseKeys(chunk)) {
        if (typeof ev === 'string') {
          if (state.status && !state.refreshing) state.status = null;
          if (handleKey(state, ev, tableVisible) === 'refresh') void startRefresh();
          redraw = true;
        } else if (last) {
          // drag/release without a drag in progress change nothing: skip the redraw
          if ((ev.kind === 'drag' || ev.kind === 'release') && !state.drag) continue;
          if (ev.kind === 'press' && state.status && !state.refreshing) state.status = null;
          handleMouse(state, last, ev);
          redraw = true;
        }
        if (state.quit) break;
      }
      if (state.quit) {
        if (timer) clearInterval(timer);
        stdin.off('data', onData);
        stdout.off('resize', draw);
        restore();
        process.off('exit', onExit);
        process.off('SIGTERM', onSignal);
        process.off('SIGHUP', onSignal);
        process.off('uncaughtException', onCrash);
        process.off('unhandledRejection', onCrash);
        resolve();
        return;
      }
      if (redraw) draw();
    };
    stdin.on('data', onData);
    stdout.on('resize', draw);
    draw();
  });
}
