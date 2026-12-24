<div align="center">

# Model upgrade finder

**A new model just came out. Should you switch?**

Pick the model you run today, say *Claude Opus 5.5 · low*, and see the newer models that beat it
for the same cost or less, ranked, with the exact points you gain and the cost difference.

Benchmarks: [Artificial Analysis](https://artificialanalysis.ai) Intelligence Index and [CursorBench](https://cursor.com/cursorbench) · Vendors: Anthropic first, OpenAI second

![Node ≥ 23.6](https://img.shields.io/badge/node-%E2%89%A5%2023.6-3c873a) ![Zero runtime dependencies](https://img.shields.io/badge/runtime%20deps-0-2350d8) ![TypeScript](https://img.shields.io/badge/TypeScript-no%20build%20step-3178c6) [![MIT license](https://img.shields.io/badge/license-MIT-555)](LICENSE)

<img src="docs/media/tui-overview.gif" alt="The terminal app: the top 3 replacements for Claude Opus 5.5 low, a ranking table, and a score-versus-cost chart with arrows to the best picks" width="100%">

</div>

## Why

Each agent in a pipeline (orchestrator, reviewer, coder…) usually runs a model at a chosen effort level, picked as a trade-off
between capability and cost. Every release reshuffles that trade-off: a newer, *smaller* model can beat last
generation's flagship at half the price. Finding that out means cross-reading several leaderboards and doing
the percentages by hand.

This project does that for you. It reads both benchmarks, lines up every model and effort level, and answers one
question for each of your roles: **which model gives me more capability for about the same cost?**

## Three ways to use it

| | | |
|---|---|---|
| **[Terminal app](model-upgrade-cli/)** | A full-screen, mouse-friendly terminal UI. Type a model, and the top 3, the ranking and the chart update as you type. | `model-upgrade` |
| **[Web app](model-upgrade-web/)** | The same engine in your browser, with an interactive zoomable chart. Runs locally. | `npm run dev` |
| **[Agent check](model-upgrade-cli/skill/model-upgrade-check/)** | A non-interactive report (Markdown tables or JSON) plus a ready-made agent skill, for a periodic "should we upgrade?" check. | `model-upgrade check` |

All three share one ranking engine and one file of saved roles.

## Quick start

You need **Node 23.6 or newer** (it runs the TypeScript sources directly). Nothing else is required.

```bash
git clone <this-repo-url> model-upgrade-finder
cd model-upgrade-finder/model-upgrade-cli
npm link            # puts `model-upgrade` on your PATH (optional)
model-upgrade       # or: node bin/model-upgrade.js
model-upgrade --help   # every command and flag; press ? inside the app for keys
```

The web app:

```bash
cd model-upgrade-finder/model-upgrade-web
npm run dev         # then open http://127.0.0.1:5178
```

Both start on bundled sample data. Press **r** (terminal) or **Refresh data** (web) to read the latest figures.
Live CursorBench figures need a headless browser; see [Data](#data).

## The terminal app

<table>
<tr>
<td width="50%"><b>Search as you type</b><br>Short forms work: <code>son 5.6 med</code>, <code>gpt sol x</code>, <code>o5.5 l</code>.<br><img src="docs/media/tui-search.gif" alt="Typing gpt sol and son 5.6 med into the search bar, with matches showing scores and costs"></td>
<td width="50%"><b>Filters and weights</b><br>Cost cap, vendors and the capability-vs-savings weight. The ranking re-orders instantly.<br><img src="docs/media/tui-filters.gif" alt="Clicking cost cap presets and vendor filters, then moving the weight slider while the ranking re-orders"></td>
</tr>
<tr>
<td><b>Roles</b><br>Save the model each agent uses. Click a role to load it; Ctrl+S saves a new one.<br><img src="docs/media/tui-roles.gif" alt="Switching between saved roles and saving GPT-6.2 Sol medium as a new advisor role"></td>
<td><b>The chart</b><br>◆ is you; arrows point at the best pick per vendor. Zoom, pan, fit, switch benchmark.<br><img src="docs/media/tui-chart.gif" alt="Zooming and panning the character chart, then switching between Artificial Analysis and CursorBench"></td>
</tr>
</table>

Full guide: [model-upgrade-cli/README.md](model-upgrade-cli/README.md).

## The web app

<img src="docs/media/web-overview.gif" alt="The web app: picking a model, changing the cost cap, then scrolling to the chart and the full ranking" width="100%">

<table>
<tr>
<td width="33%"><b>Filters and weights</b><br><img src="docs/media/web-filters.gif" alt="Dragging the cost cap and weight sliders in the web app"></td>
<td width="33%"><b>Zoomable chart</b><br><img src="docs/media/web-chart.gif" alt="Zooming, panning and fitting the web chart, then switching to CursorBench"></td>
<td width="33%"><b>Roles</b><br><img src="docs/media/web-roles.gif" alt="Loading saved roles and saving a new advisor role in the web app"></td>
</tr>
</table>

Full guide: [model-upgrade-web/README.md](model-upgrade-web/README.md).

## For agents: the periodic check

```bash
model-upgrade check --refresh
```

This prints, for every saved role, the best **same-vendor** upgrade and the best pick from any vendor, as Markdown
tables an LLM can read directly (`--json` for scripts):

```text
## Same vendor (recommended: 1 of 3 can upgrade)

| Role         | Current model         | Suggested model            | Intelligence (AA)   | AA cost/task         | CursorBench              | Cursor cost/task     | Value |
|--------------|-----------------------|----------------------------|---------------------|----------------------|--------------------------|----------------------|-------|
| orchestrator | Claude Opus 5.5 · low | Claude Sonnet 5.6 · medium | +17.0 pts (32 → 49) | −36% ($1.16 → $0.74) | +8.4 pts (42.7% → 51.1%) | −36% ($1.43 → $0.92) | 36.3  |
```

`model-upgrade models` lists every model and effort the tool knows, so an agent never has to guess a name.
The [agent skill](model-upgrade-cli/skill/model-upgrade-check/SKILL.md) tells an agent how to run the check, how to read
it, and to report back without changing anything: switching models stays your decision.

## How the ranking works

1. **Hard limits.** A candidate must score higher than your model, gain at least your minimum points, and cost no more per
   task than your cap (for example +10%), judged on the blend of both benchmarks when ranking by both.
2. **Value score.** Survivors are ordered by
   `value = w × capability gain % + (1 − w) × cost saving %`, with `w` = 70% by default.
   Capability and cost each average Artificial Analysis and CursorBench (50/50 by default; both weights are sliders).
3. **Honest gaps.** A model missing from one benchmark is ranked on the other, and the app says so. When nothing
   qualifies, it names the blocker and the smallest cost cap that would change the answer.

Every number is shown as the change *and* the raw values, for example `+17 pts  32 → 49` and `−36%  $1.16 → $0.74`.
The details are in [DESIGN.md](model-upgrade-cli/DESIGN.md).

## Data

| Source | What is used | How it is read |
|---|---|---|
| **Artificial Analysis** | Intelligence Index (0–100) and cost to run the index, per task | The public models page, or the official API if `AA_API_KEY` is set |
| **CursorBench** | % of tasks solved and average cost per task, per model and effort | The public results table, through a headless browser |

- Refreshed data is cached in `~/.cache/model-upgrade/` (set `MODEL_UPGRADE_HOME` to move it). Both apps refresh on start and every 5 minutes.
- For live CursorBench figures, install the optional browser once:
  ```bash
  cd model-upgrade-cli && npm i playwright && npx playwright install chromium
  ```
- Refresh reads every current model and effort on both sites and adds new ones on its own. Ambiguous names are reported as unmatched, never guessed.

This project is not affiliated with Artificial Analysis, Cursor, Anthropic or OpenAI. Benchmark figures belong to
their publishers; check their sites for terms of use and the latest numbers.

## Repository layout

```text
model-upgrade-cli/     terminal app, one-shot and agent commands, shared ranking engine, data collectors
  skill/               the agent skill (SKILL.md)
model-upgrade-web/     local web app (Node server + vanilla TypeScript front end), reuses the CLI's engine
docs/media/            the GIFs in this README
docs/record/           scripts that re-record those GIFs from the real apps
```

## Development

```bash
cd model-upgrade-cli && npm test     # ranking, data, layout and command tests (no network)
cd model-upgrade-web && npm test
```

The GIFs are generated, not screen-captured by hand: [docs/record](docs/record/README.md) drives the real apps on a
fixed data snapshot, so they can be re-recorded after any UI change with one command.

## License

[MIT](LICENSE)
