// Shared helpers for the README recordings: load Playwright, and turn timed PNG frames into a small GIF with ffmpeg.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const MEDIA = join(ROOT, 'docs', 'media');

/** Playwright is an optional dependency of the terminal app (it reads CursorBench); reuse that install. */
export async function loadPlaywright(): Promise<typeof import('playwright')> {
  const req = createRequire(join(ROOT, 'model-upgrade-cli', 'package.json'));
  try {
    const mod = await import(pathToFileURL(req.resolve('playwright')).href);
    return (mod.chromium ? mod : mod.default) as typeof import('playwright');
  } catch {
    console.error('Playwright is needed: cd model-upgrade-cli && npm i playwright && npx playwright install chromium');
    process.exit(1);
  }
}

export interface Frame { png: Buffer; ms: number }

/** Writes frames (each shown for `ms`) as an optimised GIF. Needs ffmpeg on PATH. */
export function framesToGif(frames: Frame[], out: string, width?: number) {
  const dir = join(MEDIA, '.frames-' + process.pid);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let list = '';
  frames.forEach((f, i) => {
    const name = `f${String(i).padStart(5, '0')}.png`;
    writeFileSync(join(dir, name), f.png);
    list += `file '${name}'\nduration ${(f.ms / 1000).toFixed(3)}\n`;
  });
  // concat needs the last file twice for its duration to count
  list += `file 'f${String(frames.length - 1).padStart(5, '0')}.png'\n`;
  writeFileSync(join(dir, 'list.txt'), list);
  const scale = width ? `scale=${width}:-1:flags=lanczos,` : '';
  const r = spawnSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
    '-filter_complex', `[0:v]${scale}split[a][b];[a]palettegen=stats_mode=full:max_colors=128:reserve_transparent=0[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
    '-fps_mode', 'vfr', '-loop', '0', out,
  ], { stdio: 'inherit' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error('ffmpeg failed (is it installed?)');
  const kb = Math.round(statSync(out).size / 1024);
  console.log(`  ${out.slice(ROOT.length)}  ${frames.length} frames, ${(frames.reduce((a, f) => a + f.ms, 0) / 1000).toFixed(1)} s, ${kb} KB`);
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
