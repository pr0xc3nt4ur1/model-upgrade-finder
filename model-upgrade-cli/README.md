# model-upgrade: the terminal app

A full-screen terminal app that finds newer models giving you more capability for about the same cost, or less.
Type the model you use, and the top 3, the full ranking and a score-versus-cost chart update as you type.
Keyboard and mouse both work.

<img src="../docs/media/tui-overview.gif" alt="The terminal app: top 3 replacements, ranking table and chart" width="100%">

The same package also has the [one-shot commands](#one-shot-commands) and the [agent check](#for-agents) used by the
[agent skill](skill/model-upgrade-check/SKILL.md). The [web app](../model-upgrade-web/) reuses its engine.

## Install and run

Node **23.6 or newer** (Node runs the TypeScript sources directly). There are no runtime dependencies and no build step.

```bash
cd model-upgrade-cli
node bin/model-upgrade.js        # opens the app
npm link                         # optional: then just `model-upgrade`
model-upgrade --role coder       # open with a saved role loaded
model-upgrade --help             # every command and flag
```

Inside the app, press **?** for the full list of keys.

Best at 150×44 or larger. The layout adapts down to 80×24 (the chart moves behind a key on narrow screens).

## A tour of the screen

```text
┌ header ─ data source, read date, r refresh, ? help ───────────────────────────────────────────┐
│ Filters   cost cap · vendors · rank by · min gain · capability/savings and AA/Cursor weights  │
│ 1st / 2nd / 3rd   the top 3 replacements, each with points gained and cost change per source  │
│ Ranking (left)                                   │ Chart (right): score vs cost, ◆ = you       │
│ Search bar (always there)                        │ Your model · role · ★ Save as role          │
└ saved roles: [1 orchestrator] [2 reviewer] [3 coder] ─────────────────────────────── key hints ┘
```

Every comparison shows the change first and the raw values after it:

| You see | It means |
|---|---|
| `Intelligence +17.0 pts  32.0 → 49.0` | Artificial Analysis Intelligence Index, out of 100 |
| `AA cost −36%  $1.16 → $0.74` | Cost to run one Intelligence Index task |
| `CursorBench +8.4 pts  42.7% → 51.1%` | Share of CursorBench tasks solved |
| `Cursor cost −36%  $1.43 → $0.92` | Average cost per CursorBench task |
| `value 36.3` | The ranking score (see [How the ranking works](#how-the-ranking-works)) |

## Search

<img src="../docs/media/tui-search.gif" alt="Typing gpt sol and son 5.6 med into the search bar" width="100%">

- Start typing anywhere: the search bar at the bottom picks it up.
- Matches pop up with their scores and costs. **↑/↓** to move, **Enter** or click to use one.
- Short forms work: `opus 5.5 low`, `son 5.6 med`, `gpt sol x`, `o5.5 l`.
- **Esc** leaves the search; **/** jumps back into it.

## Filters and weights

<img src="../docs/media/tui-filters.gif" alt="Changing cost cap, vendors and weights" width="100%">

| Filter | Choices | What it does |
|---|---|---|
| **Cost cap** | same · +10% · +25% · +50% · any, or `‹ ›` in 5% steps | The most extra cost per task you accept. Ranking by both, it applies to the blended cost |
| **Vendors** | A+O · Anthropic · OpenAI · All | Which vendors can be suggested |
| **Rank by** | Both · AA · Cursor | Which benchmarks must agree |
| **Min gain** | 0 · +3 · +5 · +10 pts | Ignore upgrades smaller than this |
| **Weights** | capability vs savings, AA vs Cursor | How the value score is blended |

Click a chip, or **Tab** to the filters panel and use **↑/↓** to pick a row and **←/→** to change it. Click inside a weight
bar to set it directly. Everything updates as you change it.

## Roles

<img src="../docs/media/tui-roles.gif" alt="Switching roles and saving a new advisor role" width="100%">

A role is a name for the model one of your agents uses, for example `orchestrator → Claude Opus 5.5 · low`.

- **Load:** click a role at the bottom, or press **1–9** (outside the search bar). The search popup lists roles too.
- **Save:** pick a model, press **Ctrl+S** (or click **★ Save as role**), then **1–9** to overwrite a role or **n** to name a new one.
- **Remove:** in the same panel press **d**, then the role's number.

Roles are stored in `model-upgrade.config.json`, looked up in this order: the current directory, next to the app,
then `~/.config/model-upgrade/config.json`. The file is git-ignored; start from
[`model-upgrade.config.example.json`](model-upgrade.config.example.json). It also holds the default filters:

```json
{
  "roles": { "orchestrator": "Claude Opus 5.5 · low", "reviewer": "Claude Sonnet 5.5 · medium", "coder": "Claude Sonnet 5.5 · high" },
  "defaults": { "cap": 10, "minGain": 0, "rankBy": "both", "vendors": "AO", "capabilityWeight": 0.7, "aaWeight": 0.5 }
}
```

The web app reads and writes the same file.

## The chart

<img src="../docs/media/tui-chart.gif" alt="Zooming, panning and switching the chart's benchmark" width="100%">

- **◆ You** is your model. Click it to show its name.
- Numbered badges are the top 3. Arrowheads point at the best pick from each vendor (Anthropic in orange, OpenAI in white).
- **b** or the **Blend** tab plots what the ranking uses: capability and cost change against your model, averaged over both benchmarks.
- The dashed line is your cost cap (on the Blend tab when ranking by both); hollow dots are over it.
- **Tab** to the chart, then: **+/−** or the scroll wheel to zoom, arrows / **hjkl** / drag to pan, **f** to fit your
  options, **a/c** (or the AA / Cursor tabs) to switch benchmark. `[reset]` goes back.
- Click a ranking row to highlight that model on the chart; click it again, or press **Enter**, to make it your model.

## Keys

| Where | Keys |
|---|---|
| Anywhere | type to search · **Tab / Shift+Tab** panels · **Ctrl+S** save role · **r** refresh · **?** help · **Ctrl+C** quit |
| Search | **↑/↓** pick · **Enter** use · **Esc** leave · **Ctrl+U** clear |
| Filters | **↑/↓** row · **←/→** change |
| Ranking | **↑/↓** select · **Enter** use as mine · **x** show the models that don't qualify |
| Chart | **+/−** zoom · arrows/**hjkl** pan · **f** fit · **a/c** benchmark |
| Outside search | **1–9** load role · **q** quit |

The mouse is on while the app runs. To select text, hold **Option** (iTerm2, Terminal.app) or **Shift** (most other
terminals) while dragging.

## How the ranking works

1. **Hard limits** (on every benchmark it is ranked on): the candidate scores higher than your model, gains at least
   the minimum points, and costs no more per task than your cap.
2. **Value score:** `value = w × capability gain % + (1 − w) × cost saving %`, with `w` = 70% by default. In "Both"
   mode, each term averages Artificial Analysis and CursorBench using the AA weight (50% by default). Ties go to the
   cheaper model.
3. **Missing data:** if your model is in only one benchmark, ranking uses that one and a notice says so.
4. **Nothing qualifies:** the 1st card names the blocker, for example *"17 models score higher but cost more than
   $0.52 (cheapest: GPT-6.2 Sol · high, +40%). Try +45%."* Click it, or press Enter, to apply.

The exact formulas are in [DESIGN.md](DESIGN.md).

## Data

- Starts on bundled **sample data**; the header always says which data you are on and how old it is.
- **Refresh:** press **r**, or run `model-upgrade refresh`. The app also refreshes on start and every 5 minutes
  (`MODEL_UPGRADE_AUTO_REFRESH=0` turns that off; another number sets the minutes).
- Refreshed data is cached in `~/.cache/model-upgrade/dataset.json` (`MODEL_UPGRADE_HOME` moves it).
- **Artificial Analysis** is read from its public models page, or from the official API if `AA_API_KEY` is set.
  Behind an HTTP proxy, run with `NODE_USE_ENV_PROXY=1`.
- **CursorBench** needs a headless browser, installed once:
  ```bash
  npm i playwright && npx playwright install chromium
  ```
  Without it, CursorBench stays on the last saved figures and the app says so.
- **Every model, every effort.** Artificial Analysis only puts its chart's default models on the overview page, so
  refresh also reads one page per current model family (about 60 MB; reused for an hour while an app stays open).
- **New models appear on their own.** A name that reads cleanly as "model + effort" is added to the list. It has
  figures only from the sources that list it. Ambiguous names are reported as unmatched, never guessed; fix those
  in `src/data/aliases.ts`.

## One-shot commands

```bash
model-upgrade "opus 5.5 low" --cap 10 --rank both --vendors AO   # print the top 3 and ranking, then exit
model-upgrade "opus 5.5 low" --weight 50 --chart aa              # different weight, include the chart
model-upgrade --role coder --json                                # machine-readable
model-upgrade roles                                              # list saved roles
model-upgrade refresh --dry-run                                  # show what a refresh would change
```

## For agents

```bash
model-upgrade check --refresh            # every saved role: best same-vendor upgrade + best from any vendor
model-upgrade check "opus 5.5 low"       # any model
model-upgrade check --role coder --json  # one role, as JSON
model-upgrade models "sonnet 5.6"        # list known models and efforts (add --json)
```

`check` prints Markdown tables with a verdict line (`switch X → Y`, or keep), and warns when the data is sample data or
more than 14 days old. In JSON, `upgradesFound` counts the same-vendor upgrades. The ready-made
[agent skill](skill/model-upgrade-check/SKILL.md) wraps this for a periodic check; copy its folder into your agent's skills
directory.

## Develop

```bash
npm test                                   # node:test, no network
npm run typecheck                          # needs `npm i` for TypeScript
node scripts/frame.ts 150 44               # print one frame of the app as text, no TTY needed
node scripts/frame.ts 150 44 tab tab tab f # …after pressing keys
```

Code map: `src/core` (ranking, search, formatting; no I/O), `src/data` (sample data, collectors, cache),
`src/render` (cell-buffer screen, chart, tables), `src/tui` (state and layout), `src/cli.ts` (commands).
