/**
 * One process, one URL, no dependencies.
 *   node server/index.ts --dev   serves src/ (TypeScript stripped on the fly, no caching) + API
 *   node server/index.ts         serves the built dist/ + API
 * PORT (default 5178) and HOST (default 127.0.0.1) can be set in the environment.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { getData, refreshData, saveRole } from './api.ts';
import { resolveSource, toJs, WEB_ROOT } from './transpile.ts';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 5178;
const HOST = process.env.HOST || '127.0.0.1';
const DIST = join(WEB_ROOT, 'dist');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, cache = 'no-store') {
  res.writeHead(status, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  res.end(body);
}
const json = (res: ServerResponse, status: number, body: unknown) => send(res, status, TYPES['.json'], JSON.stringify(body));

/** Reads a small JSON request body (4 KB max). */
function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((ok, fail) => {
    let buf = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => {
      buf += c;
      if (buf.length > 4096) { req.destroy(); fail(Object.assign(new Error('body too large'), { status: 413 })); }
    });
    req.on('end', () => { try { ok(JSON.parse(buf || '{}')); } catch { fail(Object.assign(new Error('bad JSON'), { status: 400 })); } });
    req.on('error', fail);
  });
}

async function api(path: string, req: IncomingMessage, res: ServerResponse) {
  try {
    if (path === '/api/data' && req.method === 'GET') return json(res, 200, getData());
    if (path === '/api/refresh' && req.method === 'POST') return json(res, 200, await refreshData());
    if (path === '/api/roles' && req.method === 'POST') {
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'send JSON' });
      return json(res, 200, saveRole(await readJson(req)));
    }
    json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, (e as { status?: number }).status ?? 500, { error: (e as Error).message });
  }
}

function serveDev(path: string, res: ServerResponse) {
  if (path === '/' || path === '/index.html') return send(res, 200, TYPES['.html'], readFileSync(join(WEB_ROOT, 'index.html')));
  const file = resolveSource(path);
  if (!file || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'text/plain', 'not found');
  const ext = extname(file);
  if (ext === '.ts') {
    try {
      return send(res, 200, TYPES['.ts'], toJs(file));
    } catch (e) {
      console.error((e as Error).message);
      return send(res, 500, TYPES['.ts'], `console.error(${JSON.stringify((e as Error).message)})`);
    }
  }
  if (ext === '.css') return send(res, 200, TYPES['.css'], readFileSync(file));
  send(res, 404, 'text/plain', 'not found');
}

function serveDist(path: string, res: ServerResponse) {
  let file = normalize(join(DIST, path));
  if (file !== DIST && !file.startsWith(DIST + sep)) return send(res, 403, 'text/plain', 'forbidden');
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
  createReadStream(file).pipe(res);
}

if (!DEV && !existsSync(join(DIST, 'index.html'))) {
  console.error('No build found. Run "npm run build" first, or use "npm run dev".');
  process.exit(1);
}

const server = createServer((req, res) => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname);
  } catch {
    return send(res, 400, 'text/plain', 'bad request');
  }
  if (path.startsWith('/api/')) return void api(path, req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'method not allowed');
  if (DEV) serveDev(path, res);
  else serveDist(path, res);
});

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Try: PORT=5179 npm run ${DEV ? 'dev' : 'start'}` : e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/`;
  console.log(`\n  Model upgrade finder${DEV ? ' (dev: reload the page after edits)' : ''}\n  Open ${url}\n`);
});

const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
