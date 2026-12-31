# Model upgrade finder: the web app

The same ranking engine as the [terminal app](../model-upgrade-cli/), in your browser: pick your model, set how much
extra cost you accept, and see the top 3 replacements, a zoomable chart with arrows to the best picks, and the full ranking.
It runs on your machine; nothing is sent anywhere except the optional data refresh from the two benchmark sites.

<img src="../docs/media/web-overview.gif" alt="Picking a model, changing the cost cap, then scrolling to the chart and the ranking" width="100%">

## Run

Node **23.6 or newer**. No dependencies to install.

```bash
cd model-upgrade-web
npm run dev          # http://127.0.0.1:5178, serves the TypeScript sources directly
```

For a built, cached copy:

```bash
npm run build        # writes dist/
npm start
```

`PORT` and `HOST` change the address (default `127.0.0.1:5178`, local only).

## What's on the page

### Your model and saved roles (left column)

- **Search:** type `opus 5.5 low`, `son 5.6 med`, `gpt sol x`… Matches show their scores and costs; ↑/↓ and Enter, or click.
- **Saved roles:** one click loads the model an agent uses. **★ Save as role · add · remove** saves the current model
  over an existing role, under a new name, or removes a role.
- Roles live in the terminal app's `model-upgrade.config.json`, so both apps always agree.

<img src="../docs/media/web-roles.gif" alt="Loading saved roles and saving a new advisor role" width="100%">

### Filters (left column)

| Control | What it does |
|---|---|
| **Max extra cost per task** | Presets (same or cheaper, +10%, +25%, +50%, any) or a slider from −50% to +100%. Ranking by both, it applies to the blended cost; with one benchmark, the card underneath shows its cost limit. |
| **Must gain at least** | Ignore upgrades smaller than 3, 5 or 10 points. |
| **Rank by** | Both benchmarks, or Artificial Analysis / CursorBench only. |
| **Capability vs savings** | How much the value score rewards gaining points versus saving money (70/30 by default). |
| **Artificial Analysis vs CursorBench** | How the two benchmarks are blended when ranking by both (50/50 by default). |
| **Vendors** (above the top 3) | Anthropic + OpenAI, Anthropic, OpenAI, or all. |

Everything recalculates as you click or drag; **Reset to defaults** puts it back.

<img src="../docs/media/web-filters.gif" alt="Dragging the cost cap and the weight sliders" width="100%">

### Top 3 replacements

Three cards, 1st to 3rd, each with its value score, its capability and cost change, and four aligned rows:
Intelligence Index, AA cost per task, CursorBench solved and Cursor cost per task, each as *change* then *yours → theirs*.
A line under the cards names the best Anthropic and the best OpenAI pick and where they rank.

When nothing qualifies, the 1st card says why and offers the smallest change that would help, for example
**Try +45%**.

### The chart: "Where you are, and where to move"

- Score against cost per task (log scale) for every model, on either benchmark.
- **You** marks your model; arrows run from you to the best Anthropic and the best OpenAI pick; blue badges are the top 3.
- **Blend** plots what the ranking uses: capability and cost change against your model, averaged over both benchmarks.
- The dashed line is your cost cap (on the Blend tab when ranking by both); faded dots are over it.
- Hover a dot for its numbers. Scroll or **+ / −** to zoom, drag to pan, double-click to zoom in.
- **Fit to my options** frames you and the top picks; **Show all** zooms out; **Full screen** gives the chart the whole window.

<img src="../docs/media/web-chart.gif" alt="Zooming, panning, fitting and switching the chart to CursorBench" width="100%">

**Labs and search.** The chips under the chart title show or hide an AI lab on the chart only (Shift-click shows only that lab); the ranking is unaffected. Type in the search field above them and press comma or Enter to add a tag, for example `gemini, opus high`: tags add up, and the words inside one tag must all match. Matches are ringed, everything else fades, and **Zoom to matches** frames them. Every lab in the data has a chip. On the Blend tab a model with figures on only one benchmark is drawn as a hollow dot, placed by that benchmark, and is not ranked. Lab names come from Artificial Analysis, so they are complete only after a refresh. Models that site has not scored, or gives no cost per task for, cannot be placed on the chart and are left out.

### Full ranking

The same order as the top 3, continued, with every number as a change plus the raw values, and a bar for the value
score split into its capability and cost parts. **Also show the rest** lists the models that don't qualify, each with the
reason (over the cap, scores lower, not in a benchmark…).

The filter above the table takes the same comma-separated tags. With **Also show the rest**, every model with figures on both benchmarks is numbered and keeps its number while you filter.

### What every number means

A glossary at the bottom of the page explains each metric and the formula.

## Data and refresh

- The header shows each benchmark's read date and whether it is live or sample data.
- The page refreshes on load and every 5 minutes; **Refresh data** does it now.
- Data is cached in `model-upgrade-web/.data/` (git-ignored); `MODEL_UPGRADE_HOME` moves it.
- Live CursorBench figures need the headless browser installed in the terminal app's folder
  (`cd ../model-upgrade-cli && npm i playwright && npx playwright install chromium`). Without it, CursorBench stays on
  its last figures and the page says so.

## API

The page talks to a small local JSON API, handy for scripts:

| Route | Does |
|---|---|
| `GET /api/data` | Models, sources, read dates and saved roles |
| `POST /api/refresh` | Re-reads both benchmarks and returns the new data plus a per-source outcome |
| `POST /api/roles` | `{ "role": "coder", "model": "GPT-6 Luna · max" }` saves a role; `"model": null` removes it |

## Develop

```bash
npm test             # node:test
npm run build        # bundle to dist/
```

`server/` is the Node HTTP server and API; `src/` is the front end (vanilla TypeScript, SVG chart, no framework).
Ranking, search and formatting are imported from `../model-upgrade-cli/src/core`, so both apps always rank the same way.
