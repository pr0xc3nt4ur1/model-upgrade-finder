import { parseArgs } from 'node:util';
import { loadConfig, saveRoles } from './config.ts';
import { rank, type Cap, type RankBy, type RankOptions, type Scope } from './core/rank.ts';
import { resolveModel, search } from './core/search.ts';
import { VENDOR_NAME } from './data/types.ts';
import { refresh } from './data/refresh.ts';
import { cachePath, describeData, loadDataset, saveDataset } from './data/store.ts';
import type { ModelRow, SourceKey } from './data/types.ts';
import { renderOneShot, toJson } from './render/oneshot.ts';
import { checkMarkdown, runCheck, type CheckTarget } from './check.ts';
import { detectColorMode } from './render/screen.ts';
import { detectTheme } from './render/theme.ts';

const HELP = `model-upgrade: which newer model beats mine at about the same cost?

  model-upgrade                     open the interactive app (type a model, results update live)
  model-upgrade --role coder        open the app with a saved role preselected

One-shot (prints and exits):
  model-upgrade "opus 5.5 low" [--cap 10|any] [--gain 3] [--rank both|aa|cb]
                [--vendors AO|A|O|all] [--weight 70] [--aa-weight 50] [--all] [--chart aa|cb|blend] [--json]

For agents (non-interactive, plain Markdown tables; add --json for JSON):
  model-upgrade check [--refresh] [--role <name>] ["<model>" ...] [--cap 10] [--gain 0] [--vendors AO] [--json]
      For each saved role (or each quoted model), the best upgrade from the SAME vendor and the best from
      Anthropic + OpenAI. --refresh re-reads both sites first (falls back to saved data if that fails).

  model-upgrade models ["<search>"] [--vendors A|O|X] [--json]
      Every model + effort the tool knows, with its scores and costs. Use these names with check.

Other:
  model-upgrade refresh [--only aa|cb] [--dry-run]   re-read Artificial Analysis + CursorBench
  model-upgrade roles                                list saved roles (in the app: Ctrl+S saves, 1-9 load)
  --data <file>  --config <file>  --theme dark|light  -h --help
`;

function fail(msg: string): never {
  process.stderr.write(`model-upgrade: ${msg}\n`);
  process.exit(2);
}

function parseCap(v: string): Cap {
  if (/^(any|none|inf)$/i.test(v)) return 'any';
  const n = Number(v.replace('%', ''));
  if (!Number.isFinite(n) || n < -90) fail(`--cap must be a percentage (e.g. 10, 0, -20) or "any", got "${v}"`);
  return n;
}
const pct01 = (v: string, flag: string) => {
  const n = Number(v.replace('%', ''));
  if (!Number.isFinite(n) || n < 0 || n > 100) fail(`${flag} must be 0-100`);
  return n / 100;
};

async function main() {
  const { values: f, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      role: { type: 'string', short: 'r' },
      cap: { type: 'string' },
      gain: { type: 'string' },
      rank: { type: 'string' },
      vendors: { type: 'string' },
      weight: { type: 'string', short: 'w' },
      'aa-weight': { type: 'string' },
      json: { type: 'boolean' },
      all: { type: 'boolean' },
      chart: { type: 'string' },
      print: { type: 'boolean', short: 'p' },
      interactive: { type: 'boolean', short: 'i' },
      data: { type: 'string' },
      config: { type: 'string' },
      theme: { type: 'string' },
      only: { type: 'string' },
      'dry-run': { type: 'boolean' },
      refresh: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (f.help) { process.stdout.write(HELP); return; }

  const cfg = loadConfig(f.config);
  const data = loadDataset(f.data);
  if (data.warning) process.stderr.write(`model-upgrade: ${data.warning}; using bundled sample data\n`);
  const models = data.dataset.models;

  if (positionals[0] === 'refresh') {
    process.stderr.write(`Refreshing… (currently: ${describeData(data)})\n`);
    const only = f.only as SourceKey | undefined;
    if (only && only !== 'aa' && only !== 'cb') fail('--only must be aa or cb');
    const { dataset, reports, changed } = await refresh(data.dataset, { only, apiKey: process.env.AA_API_KEY });
    for (const r of reports) {
      const name = r.source === 'aa' ? 'Artificial Analysis' : 'CursorBench';
      if (!r.ok) process.stdout.write(`✗ ${name}: ${r.error}\n`);
      else process.stdout.write(`✓ ${name}: ${r.matched} models matched${r.added.length ? `, ${r.added.length} new added` : ''}\n`);
      for (const a of r.added) process.stdout.write(`    added: ${a}\n`);
      for (const n of r.notes) process.stdout.write(`    note: ${n}\n`);
      for (const u of r.unmatched) process.stdout.write(`    unmatched: "${u.raw}" (${u.why}); add it to src/data/aliases.ts if it is a known model\n`);
    }
    if (!changed) { process.stdout.write(`Nothing written. Still using: ${describeData(data)}\n`); process.exitCode = 1; return; }
    if (f['dry-run']) { process.stdout.write('Dry run: nothing written.\n'); return; }
    process.stdout.write(`Saved ${saveDataset(dataset, f.data ?? cachePath())}\n`);
    return;
  }
  if (positionals[0] === 'models') {
    // Every model + effort the tool knows, so an agent (or you) can pick exact names to query.
    const vend = (f.vendors ?? 'AOX').toUpperCase().replace(/^ALL$/, 'AOX');
    const q = positionals.slice(1).join(' ').trim();
    let list = q ? search(models, q, 1000) : [...models];
    list = list.filter((m) => vend.includes(m.vendor));
    if (!q) list.sort((a, b) => 'AOX'.indexOf(a.vendor) - 'AOX'.indexOf(b.vendor) || a.name.localeCompare(b.name, 'en', { numeric: true }));
    const rows = list.map((m) => ({ name: m.name, vendor: VENDOR_NAME[m.vendor], aa: m.aa, cb: m.cb }));
    if (f.json) { process.stdout.write(JSON.stringify({ data: describeData(data), count: rows.length, models: rows }, null, 2) + '\n'); return; }
    const money = (x: number) => `$${x.toFixed(2)}`;
    const cell = (r: { score: number; cost: number } | null, pct: boolean) => (r ? `${pct ? r.score.toFixed(1) + '%' : r.score.toFixed(0)} · ${money(r.cost)}` : '—');
    process.stdout.write(`# Models (${rows.length}) · ${describeData(data)}\n\n`);
    process.stdout.write('| Model · effort | Vendor | Intelligence (AA) · cost/task | CursorBench solved · cost/task |\n|---|---|---|---|\n');
    for (const r of rows) process.stdout.write(`| ${r.name} | ${r.vendor} | ${cell(r.aa, false)} | ${cell(r.cb, true)} |\n`);
    process.stdout.write('\nQuery any name with: model-upgrade check "<name>"  (short forms work, e.g. "son 5.6 med")\n');
    return;
  }
  if (positionals[0] === 'roles') {
    for (const [role, q] of Object.entries(cfg.roles)) process.stdout.write(`${role.padEnd(14)} ${resolveModel(models, q)?.name ?? `${q} (no match)`}\n`);
    process.stdout.write(`\n${cfg.path ? `from ${cfg.path}` : 'built-in defaults (create model-upgrade.config.json to change)'}\n`);
    return;
  }

  const o: RankOptions = { ...cfg.defaults };
  if (f.cap !== undefined) o.cap = parseCap(f.cap);
  if (f.gain !== undefined) { o.minGain = Number(f.gain); if (!Number.isFinite(o.minGain) || o.minGain < 0) fail('--gain must be ≥ 0'); }
  if (f.rank !== undefined) { if (!['both', 'aa', 'cb'].includes(f.rank)) fail('--rank must be both, aa or cb'); o.rankBy = f.rank as RankBy; }
  if (f.vendors !== undefined) {
    const v = f.vendors.toUpperCase().replace(/^ALL$/, 'AOX').split('').sort((a, b) => 'AOX'.indexOf(a) - 'AOX'.indexOf(b)).join('');
    if (!['AO', 'A', 'O', 'AOX'].includes(v)) fail('--vendors must be AO, A, O or all');
    o.scope = v as Scope;
  }
  if (f.weight !== undefined) o.capabilityWeight = pct01(f.weight, '--weight');
  if (f['aa-weight'] !== undefined) o.aaWeight = pct01(f['aa-weight'], '--aa-weight');

  if (positionals[0] === 'check') {
    let loaded = data, note: string | null = null;
    if (f.refresh) {
      try {
        const { dataset, reports, changed } = await refresh(data.dataset, { apiKey: process.env.AA_API_KEY });
        const parts = reports.map((r) => `${r.source === 'aa' ? 'Artificial Analysis' : 'CursorBench'} ${r.ok ? `ok (${r.matched} models${r.added.length ? `, ${r.added.length} new` : ''})` : `failed (${(r.error ?? "error").split('\n')[0]})`}`);
        if (changed) { saveDataset(dataset, f.data ?? cachePath()); loaded = loadDataset(f.data); }
        note = `${parts.join(' · ')}${changed ? '' : ' · nothing new, using saved data'}`;
      } catch (e) {
        note = `failed (${(e as Error).message.split('\n')[0]}), using saved data`;
      }
    }
    const names = positionals.slice(1);
    let targets: CheckTarget[];
    if (names.length) targets = names.map((q) => ({ role: null, query: q }));
    else if (f.role) targets = [{ role: f.role, query: cfg.roles[f.role] ?? fail(`unknown role "${f.role}". Known: ${Object.keys(cfg.roles).join(', ')}`) }];
    else targets = Object.entries(cfg.roles).map(([role, q]) => ({ role, query: q }));
    if (!targets.length) fail('no saved roles; name a model, e.g. model-upgrade check "opus 5.5 low"');
    const rep = runCheck(loaded, targets, o, note);
    process.stdout.write(f.json ? JSON.stringify(rep, null, 2) + '\n' : checkMarkdown(rep));
    return;
  }

  let baseline: ModelRow | null = null;
  if (f.role) {
    const q = cfg.roles[f.role] ?? fail(`unknown role "${f.role}". Known: ${Object.keys(cfg.roles).join(', ')}`);
    baseline = resolveModel(models, q) ?? fail(`role ${f.role} points at "${q}", which matches no model`);
  }
  const query = positionals.join(' ').trim();
  if (query) baseline = resolveModel(models, query) ?? fail(`no model matches "${query}". Try fewer words, e.g. "opus 5.5 low".`);

  const theme = detectTheme(f.theme);
  const tty = !!process.stdout.isTTY && !!process.stdin.isTTY;
  const oneShot = !f.interactive && (!!query || !!f.json || !!f.print || !tty);

  if (!oneShot) {
    if (!tty) fail('the interactive app needs a terminal (TTY)');
    const { initialState } = await import('./tui/state.ts');
    const { runTui } = await import('./tui/app.ts');
    const first = Object.values(cfg.roles)[0];
    const start = baseline ?? resolveModel(models, first ?? '') ?? models[0];
    const st = initialState(data, cfg.roles, start.name, o);
    st.saveRoles = (roles) => saveRoles(roles, cfg.path);
    await runTui(st, theme, { dataFile: f.data });
    return;
  }

  baseline ??= resolveModel(models, Object.values(cfg.roles)[0] ?? '') ?? models[0];
  const r = rank(models, baseline, o);
  if (f.json) { process.stdout.write(JSON.stringify(toJson(r, data), null, 2) + '\n'); return; }
  const chart = f.chart === 'aa' || f.chart === 'cb' || f.chart === 'blend' ? f.chart : f.chart !== undefined ? fail('--chart must be aa, cb or blend') : undefined;
  const width = process.stdout.columns || Number(process.env.COLUMNS) || 160;
  process.stdout.write(renderOneShot(r, data, theme, detectColorMode(process.stdout), width, { showAll: !!f.all, chart }));
}

main().catch((e) => {
  process.stdout.write('\x1b[?25h');
  process.stderr.write(`model-upgrade: ${(e as Error).stack ?? e}\n`);
  process.exit(1);
});
