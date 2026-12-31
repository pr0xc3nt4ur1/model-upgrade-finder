import { getData, postRefresh, postRole, type DataResponse } from './lib/api.ts';
import type { Cap, ModelRow, RankResult, SourceKey } from './lib/core.ts';
import { pct, rank, SAMPLE_DATASET, search, shownChart } from './lib/core.ts';
import { learnLabs } from './lib/labs.ts';
import { tagField } from './lib/tags.ts';
import { createStore, type UiState } from './lib/state.ts';
import { $, ageText, esc, fmtScore, readAt, SRC_SHORT, usd, VENDOR_COLOR, VENDOR_LABEL } from './lib/ui.ts';
import { ChartView } from './views/chart.ts';
import { bestLineHtml, podiumHtml, podiumSub } from './views/podium.ts';
import { restCount, tableBody, tableSub } from './views/table.ts';

const DEFAULT_ROLES = { orchestrator: 'Claude Opus 5.5 · low', reviewer: 'Claude Sonnet 5.5 · medium', coder: 'Claude Sonnet 5.5 · high' };
let data: DataResponse = { dataset: SAMPLE_DATASET, origin: 'sample', roles: DEFAULT_ROLES };
const store = createStore();
const chart = new ChartView();

// ---------- ranking ----------
const rankQuery = tagField($<HTMLInputElement>('#rank-q'), () => render());
function baselineOf(s: UiState): ModelRow {
  const ms = data.dataset.models;
  return ms.find((m) => m.name === s.base) ?? ms.find((m) => m.name === DEFAULT_ROLES.orchestrator) ?? ms[0];
}
function compute(s: UiState): RankResult {
  return rank(data.dataset.models, baselineOf(s), {
    cap: s.cap, minGain: s.minGain, rankBy: s.rankBy, scope: s.scope, capabilityWeight: s.w / 100, aaWeight: s.ws / 100,
  });
}

// ---------- render ----------
function render() {
  const s = store.get();
  const r = compute(s);

  // Every toggle pill reflects the state it sets.
  for (const el of document.querySelectorAll<HTMLElement>('[data-set]')) {
    const key = el.dataset.set as keyof UiState;
    const value = key === 'chart' ? shownChart(s.chart, r.baseline) : s[key];
    el.setAttribute('aria-pressed', String(JSON.stringify(value) === el.dataset.val));
  }

  renderSidebar(s, r);
  $('#top3-sub').innerHTML = podiumSub(r, s);
  $('#podium').innerHTML = podiumHtml(r);
  $('#best-line').innerHTML = bestLineHtml(r, s);
  learnLabs(data.dataset.models);
  chart.update(data.dataset.models, r, s);
  $('#rank-sub').textContent = tableSub(r);
  $('#rest-count').textContent = `(${restCount(r)})`;
  $('#rank-body').innerHTML = tableBody(r, s, rankQuery(), (n) => ($('#rank-qn').textContent = n));
  $('#value-th').title = `Value = ${s.w}% × capability gain + ${100 - s.w}% × cost saving`;
  $('#rank-foot').textContent = `Big number: change against your model. Small line: yours → theirs.${data.dataset.sample ? ' Sample figures; several are approximate.' : ''}`;
}

function capLabel(c: Cap) {
  if (c === 'any') return 'No cost limit';
  if (c < 0) return `At least ${-c}% cheaper`;
  if (c === 0) return 'Same or cheaper';
  return `Up to ${pct(c)} more`;
}

function renderSidebar(s: UiState, r: RankResult) {
  const b = r.baseline;
  const src = (k: SourceKey, label: string) => (b[k] ? `${label} ${fmtScore(k, b[k]!.score)} at ${usd(b[k]!.cost)}` : `not in ${label}`);
  $('#selected').innerHTML = `<span class="selected-tag">Selected</span>
    <span class="selected-name">${esc(b.name)}</span>
    <span class="selected-meta">${VENDOR_LABEL[b.vendor]} · ${src('aa', 'AA')} · ${src('cb', 'CB')}</span>`;

  renderRoles(s);

  const capRange = $<HTMLInputElement>('#cap-range');
  const capVal = String(s.cap === 'any' ? 100 : s.cap);
  if (capRange.value !== capVal) capRange.value = capVal;
  const line = (k: SourceKey, label: string) => {
    const lim = r.caps[k];
    const mine = b[k];
    const right = mine && lim !== null ? `<span><b>${lim === Infinity ? 'no cap' : `≤ ${usd(lim)}`}</b> <span class="muted">yours ${usd(mine.cost)}</span></span>` : '<span class="muted">no data for yours</span>';
    return `<div class="cap-line"><span>${label}</span>${right}</div>`;
  };
  const limits = r.effectiveRank === 'both'
    ? `<div class="cap-line"><span>${s.cap === 'any' ? 'No limit' : 'Applies to the average of the two cost changes'}</span></div>`
    : `${line('aa', 'Artificial Analysis')}${line('cb', 'CursorBench')}`;
  $('#cap-card').innerHTML = `<span class="cap-big">${capLabel(s.cap)}</span>${limits}`;

  const w = $<HTMLInputElement>('#w-range'), ws = $<HTMLInputElement>('#ws-range');
  if (w.value !== String(s.w)) w.value = String(s.w);
  if (ws.value !== String(s.ws)) ws.value = String(s.ws);
  $('#w-left').textContent = `${s.w}% capability`;
  $('#w-right').textContent = `${100 - s.w}% savings`;
  $('#ws-left').textContent = `${s.ws}% Artificial Analysis`;
  $('#ws-right').textContent = `${100 - s.ws}% CursorBench`;
  $('#ws-wrap').hidden = s.rankBy !== 'both';
  $('#rank-help').textContent = s.rankBy === 'both' ? 'Both are blended: score and cost are averaged. Only models scored by both count.' : `Only ${SRC_SHORT[s.rankBy]} scores and costs count.`;
}

// ---------- saved roles ----------
let saveOpen = false;
const cap1 = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
const shortModel = (n: string) => n.replace(/^Claude /, '');

function renderRoles(s: UiState) {
  const entries = Object.entries(data.roles);
  const chips = entries
    .map(([role, name]) => `<button class="role" type="button" data-role="${esc(name)}" aria-pressed="${name === s.base}" title="Load ${esc(name)}">${esc(cap1(role))}</button>`)
    .join('');
  const panel = !saveOpen ? '' : `<div class="save-panel" role="group" aria-label="Save as role">
    <p class="save-title">Set a role to <b>${esc(s.base)}</b>, add a new one, or × to remove one</p>
    ${entries.map(([role, name]) => `<div class="save-line"><button class="save-opt" type="button" data-save-role="${esc(role)}" ${name === s.base ? 'disabled' : ''}>
      <b>${esc(cap1(role))}</b><span>${name === s.base ? 'already this model' : `now ${esc(shortModel(name))}`}</span></button>
      <button class="save-del" type="button" data-del-role="${esc(role)}" title="Remove the ${esc(role)} role" aria-label="Remove the ${esc(role)} role">×</button></div>`).join('')}
    <form class="save-new" data-save-new>
      <input name="role" maxlength="20" placeholder="New role, e.g. planner" aria-label="New role name" />
      <button class="save-add" type="submit">Add</button>
    </form>
    <button class="save-cancel" type="button" data-save-open>Cancel</button>
  </div>`;
  $('#roles').innerHTML = `<span class="roles-label muted-sm">Saved roles</span>
    <div class="roles-row">${chips}</div>
    <button class="save-role-btn" type="button" data-save-open aria-expanded="${saveOpen}">★ Save as role · add · remove</button>${panel}`;
}

async function removeRole(role: string) {
  if (!confirm(`Remove the "${role}" role? Its model stays available; only the saved role goes.`)) return;
  try {
    const r = await postRole(role, null);
    data = { ...data, roles: r.roles };
    render();
    toast('ok', `Removed the ${role} role`);
  } catch (e) {
    toast('error', 'Could not remove the role', (e as Error).message);
  }
}

async function saveAs(role: string) {
  const model = store.get().base;
  try {
    const r = await postRole(role, model);
    data = { ...data, roles: r.roles };
    saveOpen = false;
    render();
    toast('ok', `${cap1(role.trim().toLowerCase())} is now ${model}`, 'Saved to model-upgrade.config.json, shared with the terminal app.');
  } catch (e) {
    toast('error', 'Could not save the role', (e as Error).message);
  }
}

function renderHeader() {
  const d = data.dataset;
  const chip = (k: SourceKey) => {
    const m = d.sources[k];
    // A source still carrying the bundled timestamp has never been refreshed: say so.
    const isSample = d.sample || m.fetchedAt === SAMPLE_DATASET.sources[k].fetchedAt;
    return `<a class="fresh${isSample ? ' is-sample' : ''}" href="${esc(m.url)}" target="_blank" rel="noreferrer" title="Open ${esc(m.label)}">
      <span class="fresh-name">${esc(m.label)}${m.version ? ` ${esc(m.version)}` : ''}${isSample ? ' · sample' : ' · live'}</span>
      <span class="fresh-when">read ${readAt(m.fetchedAt)} · ${ageText(m.fetchedAt)}</span></a>`;
  };
  const sample = d.sample || data.origin === 'sample'
    ? '<span class="chip-sample" title="Bundled sample figures. Press Refresh data to read the live sources.">Sample data</span>'
    : '';
  $('#fresh').innerHTML = `${sample}${chip('aa')}${chip('cb')}`;
  const banner = $('#banner');
  banner.hidden = !data.warning;
  banner.textContent = data.warning ?? '';
}

// ---------- toast ----------
let toastTimer = 0;
function toast(tone: 'ok' | 'warn' | 'error', title: string, body = '') {
  const slot = $('#toast-slot');
  clearTimeout(toastTimer);
  slot.innerHTML = `<div class="toast toast-${tone}" role="${tone === 'error' ? 'alert' : 'status'}">
    <div class="toast-text"><strong>${esc(title)}</strong>${body ? `<span>${esc(body)}</span>` : ''}</div>
    <button class="toast-x" type="button" aria-label="Dismiss">×</button></div>`;
  slot.querySelector('button')!.addEventListener('click', () => (slot.innerHTML = ''));
  toastTimer = window.setTimeout(() => (slot.innerHTML = ''), tone === 'ok' ? 5000 : 12000);
}

// ---------- controls ----------
document.addEventListener('click', (e) => {
  const t = e.target as Element;
  const set = t.closest<HTMLElement>('[data-set]');
  if (set) return store.set({ [set.dataset.set!]: JSON.parse(set.dataset.val!) } as Partial<UiState>);
  const fix = t.closest<HTMLElement>('[data-fix]');
  if (fix) return store.set(JSON.parse(fix.dataset.fix!) as Partial<UiState>);
  const delRole = t.closest<HTMLElement>('[data-del-role]');
  if (delRole) return void removeRole(delRole.dataset.delRole!);
  const saveRole = t.closest<HTMLElement>('[data-save-role]');
  if (saveRole) return void saveAs(saveRole.dataset.saveRole!);
  if (t.closest('[data-save-open]')) { saveOpen = !saveOpen; render(); if (saveOpen) $<HTMLElement>('.save-opt:not([disabled]), .save-new input').focus(); return; }
  const role = t.closest<HTMLElement>('[data-role]');
  if (role) return store.set({ base: role.dataset.role! });
});
document.addEventListener('submit', (e) => {
  const f = (e.target as Element).closest<HTMLFormElement>('[data-save-new]');
  if (!f) return;
  e.preventDefault();
  const v = (new FormData(f).get('role') as string | null)?.trim();
  if (v) void saveAs(v);
});
$<HTMLInputElement>('#cap-range').addEventListener('input', (e) => store.set({ cap: Number((e.target as HTMLInputElement).value) }));
$<HTMLInputElement>('#w-range').addEventListener('input', (e) => store.set({ w: Number((e.target as HTMLInputElement).value) }));
$<HTMLInputElement>('#ws-range').addEventListener('input', (e) => store.set({ ws: Number((e.target as HTMLInputElement).value) }));
$('#reset').addEventListener('click', () => store.reset());

// Type-ahead model search.
const q = $<HTMLInputElement>('#model-q');
const list = $<HTMLUListElement>('#model-list');
let matches: ModelRow[] = [];
let hi = 0;
function renderList() {
  const open = q.value.trim().length > 0;
  list.hidden = !open;
  q.setAttribute('aria-expanded', String(open));
  if (!open) return q.removeAttribute('aria-activedescendant');
  matches = search(data.dataset.models, q.value, 8);
  hi = Math.min(hi, Math.max(0, matches.length - 1));
  list.innerHTML = matches.length
    ? matches
        .map((m, i) => `<li id="opt-${i}" role="option" data-i="${i}" aria-selected="${i === hi}" class="${i === hi ? 'on' : ''}">
          <span class="dot" style="background:${VENDOR_COLOR[m.vendor]}"></span><span class="opt-name">${esc(m.name)}</span>
          <span class="opt-meta">${m.aa ? `AA ${fmtScore('aa', m.aa.score)} · ${usd(m.aa.cost)}` : 'AA —'}  ·  ${m.cb ? `CB ${fmtScore('cb', m.cb.score)} · ${usd(m.cb.cost)}` : 'CB —'}</span></li>`)
        .join('')
    : '<li class="empty">No model matches. Try fewer words.</li>';
  if (matches.length) q.setAttribute('aria-activedescendant', `opt-${hi}`);
}
function pick(m: ModelRow) {
  q.value = '';
  hi = 0;
  renderList();
  store.set({ base: m.name });
}
q.addEventListener('input', () => {
  hi = 0;
  renderList();
});
q.addEventListener('keydown', (e) => {
  if (list.hidden) return;
  if (e.key === 'ArrowDown') (e.preventDefault(), (hi = Math.min(hi + 1, matches.length - 1)), renderList());
  else if (e.key === 'ArrowUp') (e.preventDefault(), (hi = Math.max(hi - 1, 0)), renderList());
  else if (e.key === 'Enter' && matches[hi]) (e.preventDefault(), pick(matches[hi]));
  else if (e.key === 'Escape') ((q.value = ''), renderList());
});
q.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 120));
q.addEventListener('focus', () => renderList());
list.addEventListener('mousedown', (e) => {
  const li = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (!li) return;
  e.preventDefault();
  pick(matches[Number(li.dataset.i)]);
});
list.addEventListener('mousemove', (e) => {
  const li = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (li && Number(li.dataset.i) !== hi) ((hi = Number(li.dataset.i)), renderList());
});

// Refresh.
const btn = $<HTMLButtonElement>('#refresh');
const AUTO_MIN = 5;
let refreshing = false;
let lastAutoError = '';
let lastRefresh = 0;

/** Manual runs always report; auto runs (every AUTO_MIN minutes) report only news, and a failure only once. */
async function doRefresh(auto: boolean) {
  if (refreshing) return;
  refreshing = true;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.innerHTML = '<span class="spin" aria-hidden="true"></span> Refreshing…';
  try {
    const r = await postRefresh();
    data = r;
    renderHeader();
    render();
    // Playwright missing is a setup choice, not a failure: CursorBench simply stays on its sample figures.
    const needsSetup = (o: { ok: boolean; error?: string }) => !o.ok && /Playwright not installed/i.test(o.error ?? '');
    const setupNote = r.outcomes.some(needsSetup) ? 'CursorBench: sample figures (needs Playwright)' : '';
    const failed = r.outcomes.filter((o) => !o.ok && !needsSetup(o));
    const ok = r.outcomes.filter((o) => o.ok);
    const detail = r.outcomes.filter((o) => !needsSetup(o)).map((o) => `${SRC_SHORT[o.source]}: ${o.ok ? `updated, ${o.matched} models` : o.error}`).join('\n');
    if (!failed.length) {
      lastAutoError = '';
      if (!auto) toast('ok', ok.length ? 'Data refreshed' : 'Nothing new', [ok.map((o) => `${SRC_SHORT[o.source]}: ${o.matched} models`).join(' · '), setupNote].filter(Boolean).join('\n'));
    } else if (!auto || detail !== lastAutoError) {
      if (auto) lastAutoError = detail;
      toast(ok.length ? 'warn' : 'error', ok.length ? 'Partly refreshed' : 'Refresh failed: still using the previous data', detail);
    }
  } catch (e) {
    const msg = (e as Error).message;
    if (!auto || msg !== lastAutoError) toast('error', 'Refresh failed', msg);
    if (auto) lastAutoError = msg;
  } finally {
    refreshing = false;
    lastRefresh = Date.now();
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    btn.textContent = 'Refresh data';
    autoLabel();
  }
}
function autoLabel() {
  const el = document.getElementById('auto-note');
  if (!el) return;
  const ago = lastRefresh ? Math.floor((Date.now() - lastRefresh) / 60_000) : null;
  el.textContent = `Auto-refresh every ${AUTO_MIN} min${ago === null ? '' : ` · last ${ago ? `${ago} min ago` : 'just now'}`}`;
}
btn.insertAdjacentHTML('beforebegin', '<span id="auto-note" class="auto-note"></span>');
btn.addEventListener('click', () => void doRefresh(false));
setInterval(() => void doRefresh(true), AUTO_MIN * 60_000);
setInterval(autoLabel, 30_000);
autoLabel();
void doRefresh(true);

// ---------- start ----------
store.on(render);
renderHeader();
render();
getData()
  .then((d) => {
    data = d;
    renderHeader();
    render();
  })
  .catch((e: Error) => toast('error', 'Could not reach the local server', `${e.message}. Showing bundled sample data.`));
