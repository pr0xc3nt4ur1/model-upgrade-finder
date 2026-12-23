/**
 * Browser code is TypeScript with erasable syntax only. Node strips the types, so no bundler
 * and no dependencies are needed. Used on the fly by the dev server and ahead of time by the build.
 *
 * URL space (mirrors the folders on disk, so relative imports work the same in Node and the browser):
 *   /src/...                    -> model-upgrade-web/src/...
 *   /model-upgrade-cli/src/...  -> model-upgrade-cli/src/...   (shared ranking core, read-only)
 */
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
export const WEB_SRC = join(WEB_ROOT, 'src');
export const CLI_SRC = normalize(join(WEB_ROOT, '..', 'model-upgrade-cli', 'src'));

const MOUNTS: [string, string][] = [
  ['/src/', WEB_SRC],
  ['/model-upgrade-cli/src/', CLI_SRC],
];

/** Map a URL path to a file inside one of the mounts, or null (also blocks ../ escapes). */
export function resolveSource(urlPath: string): string | null {
  for (const [prefix, dir] of MOUNTS) {
    if (!urlPath.startsWith(prefix)) continue;
    const file = normalize(join(dir, urlPath.slice(prefix.length)));
    return file.startsWith(dir + sep) ? file : null;
  }
  return null;
}

/** File path back to its URL path (for the build). */
export function urlFor(file: string): string | null {
  for (const [prefix, dir] of MOUNTS) if (file.startsWith(dir + sep)) return prefix + file.slice(dir.length + 1).split(sep).join('/');
  return null;
}

let warned = false;
/** Strip TypeScript types. Throws with the file name on a syntax error. */
export function toJs(file: string): string {
  const src = readFileSync(file, 'utf8');
  if (!warned) {
    // stripTypeScriptTypes may print one ExperimentalWarning; silence it once.
    warned = true;
    const emit = process.emitWarning;
    process.emitWarning = (w: string | Error, ...rest: unknown[]) => {
      if (String(w).includes('stripTypeScriptTypes')) return;
      (emit as (...a: unknown[]) => void).call(process, w, ...rest);
    };
  }
  try {
    return stripTypeScriptTypes(src, { mode: 'strip' });
  } catch (e) {
    throw new Error(`${file}: ${(e as Error).message}`);
  }
}

/** Relative import specifiers in a module (static and dynamic). */
export function importsOf(js: string): string[] {
  const out = new Set<string>();
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;
  for (const m of js.matchAll(re)) out.add(m[2]);
  return [...out];
}

/** Rewrite "./x.ts" import specifiers to "./x.js" (build output). */
export const tsToJsSpecifiers = (js: string) =>
  js.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\.ts\2/g, '$1$2$3.js$2');
