/**
 * Build: strip types from the browser entry and everything it imports (including the shared
 * core from ../model-upgrade-cli), rewrite .ts specifiers to .js, and copy the page and CSS to dist/.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { importsOf, toJs, tsToJsSpecifiers, urlFor, WEB_ROOT, WEB_SRC } from '../server/transpile.ts';

const DIST = join(WEB_ROOT, 'dist');
const entry = join(WEB_SRC, 'main.ts');

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const seen = new Set<string>();
const queue = [entry];
let bytes = 0;
while (queue.length) {
  const file = queue.pop()!;
  if (seen.has(file)) continue;
  seen.add(file);
  const url = urlFor(file);
  if (!url) throw new Error(`Import outside the allowed folders: ${file}`);
  const js = toJs(file);
  for (const spec of importsOf(js)) queue.push(resolve(dirname(file), spec));
  const out = join(DIST, url.replace(/\.ts$/, '.js'));
  mkdirSync(dirname(out), { recursive: true });
  const code = tsToJsSpecifiers(js);
  writeFileSync(out, code);
  bytes += code.length;
}

mkdirSync(join(DIST, 'src'), { recursive: true });
copyFileSync(join(WEB_SRC, 'styles.css'), join(DIST, 'src', 'styles.css'));
const html = readFileSync(join(WEB_ROOT, 'index.html'), 'utf8').replace('/src/main.ts', '/src/main.js');
writeFileSync(join(DIST, 'index.html'), html);

const core = [...seen].filter((f) => !f.startsWith(WEB_SRC)).length;
console.log(`Built dist/: ${seen.size} modules (${core} from the shared core), ${(bytes / 1024).toFixed(1)} KB of JS.`);
