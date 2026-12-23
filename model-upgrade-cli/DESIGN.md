# model-upgrade: design

"I use model X at effort Y for a role. Which newer model gives me more capability at about the same or lower cost?"
The product is a **full-screen interactive terminal app**. One-shot printing (`model-upgrade "opus 5.5 low"`, `--json`) is secondary.

## Framework: zero-dependency TypeScript on Node ≥ 23.6

- **Runtime:** Node runs the `.ts` sources directly using type stripping, so there is no build step.
- **Rendering:** a small cell-buffer renderer (`src/render/screen.ts`):
  - draws boxes and styled text into a grid
  - emits one ANSI frame per change, inside a synchronized-update bracket
  - uses the alternate screen and raw-mode keys
- **Why not Ink (the default suggestion):**
  1. Zero runtime dependencies: nothing to install, nothing to audit.
  2. The UI is a fixed dashboard: boxes, aligned tables and a character-grid chart. A layout engine adds little.
  3. Startup is about 70 ms with no `node_modules` at all.
- **Swapping to Ink later:** all ranking, data and formatting code is UI-free, so swapping the presentation layer would only replace `src/tui/*` and `src/render/*`.

## Screen (target 150×44, degrades to 80×24)

Actual frame at 150×44 (from `node scripts/frame.ts 150 44`; colours stripped):

```
 model-upgrade   SAMPLE DATA  Artificial Analysis 23 Dec 2026 06:00 UTC · CursorBench 4.1 23 Dec 2026 06:00 UTC · today            r refresh   ? help
╭─ Filters ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────╮
│ Cost cap    [same]  +10%       [+25%]   [+50%] [any]   ‹  +10% ›   AA ≤ $1.28   Cursor ≤ $1.54                                                     │
│ Vendors      A+O   [Anthropic] [OpenAI] [All]                                                                                                      │
│ Rank by      Both  [AA]        [Cursor] Min gain   0  [+3] [+5] [+10] pts                                                                          │
│ Weights     Capability ███████░░░  70%  AA vs Cursor █████░░░░░  50%                                                                               │
╰────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────╯
╭─ 1st ─ ● GPT-6.2 Sol · medium ────────────────╮ ╭─ 2nd ─ ● GPT-6.2 Sol · high ──────────────────╮ ╭─ 3rd ─ ● GPT-6.2 Sol · xhigh ──────────────────╮
│ value 42.0   avg gain  +38%   avg cost  −51%  │ │ value 41.6   avg gain  +45%   avg cost  −34%  │ │ value 40.0   avg gain  +49%   avg cost  −20%   │
│ Intelligence   +16 pts      32 →     48       │ │ Intelligence   +19 pts      32 →     51       │ │ Intelligence   +20 pts      32 →     52        │
│ AA cost           −59%   $1.16 →  $0.47       │ │ AA cost           −43%   $1.16 →  $0.66       │ │ AA cost           −33%   $1.16 →  $0.78        │
│ CursorBench  +10.4 pts   40.0% →  50.4%       │ │ CursorBench  +12.1 pts   40.0% →  52.1%       │ │ CursorBench  +13.9 pts   40.0% →  53.9%        │
│ Cursor cost       −43%   $1.40 →  $0.80       │ │ Cursor cost       −25%   $1.40 →  $1.05       │ │ Cursor cost        −7%   $1.40 →  $1.30        │
╰───────────────────────────────────────────────╯ ╰───────────────────────────────────────────────╯ ╰────────────────────────────────────────────────╯
 ● Best Anthropic  #4 Claude Sonnet 5.6 · medium     ● Best OpenAI  #1 GPT-6.2 Sol · medium                     6 beat yours · ranked by both sources
╭─ Ranking · 6 beat yours ────────────────────────────────────────────────────────────────────────────╮ ╭─ AA Intelligence vs $/task ── AA ─ Cursor ─╮
│   #   Model                 Value │ Intelligence   AA $/task   │ CursorBench            Cursor $    │ │  70┤                   ┆cap                │
│ you ● Opus 5.5 · low              │           32         $1.16 │                40.0%         $1.40 │ │    │                                       │
│ 1st ● GPT-6.2 Sol · medium   42.0 │ +16  32 → 48   −59%  $0.47 │ +10.4  40.0% → 50.4%   −43%  $0.80 │ │    │                   ┆           ○       │
│ 2nd ● GPT-6.2 Sol · high     41.6 │ +19  32 → 51   −43%  $0.66 │ +12.1  40.0% → 52.1%   −25%  $1.05 │ │    │                      ○ ○    ○ ○    ○  │
│ 3rd ● GPT-6.2 Sol · xhigh    40.0 │ +20  32 → 52   −33%  $0.78 │ +13.9  40.0% → 53.9%    −7%  $1.30 │ │  60┤                   ┆○○                 │
│  #4 ● Sonnet 5.6 · medium    39.1 │ +17  32 → 49   −36%  $0.74 │ +11.1  40.0% → 51.1%   −36%  $0.90 │ │    │                       ○               │
│  #5 ● Sonnet 5.6 · low       37.6 │ +14  32 → 46   −52%  $0.56 │  +8.7  40.0% → 48.7%   −46%  $0.75 │ │    │                   ●○       ○ ○        │
│  #6 ● GPT-6.3 Astra · low    29.5 │  +9  32 → 41   −61%  $0.45 │  +4.0  40.0% → 44.0%   −46%  $0.75 │ │    │                23          ○          │
│ …                                                                                                  │ │ …
╰─ x show 26 non-qualifying ──────────────────────────────────────────────────────────────────────────╯ ╰──────────────────────[+]─[−]─[fit]─[reset]─╯
 › ▏type a model…                 │ Replacing ● Claude Opus 5.5 · low  orchestrator    AA 32 @ $1.16 · Cursor 40.0% @ $1.40
  1 orchestrator  [2 reviewer] [3 coder] [S save as role]                type search  ↑↓ pick  Enter use  Esc leave  Tab panels  ? help  Ctrl+C quit
```

**Rows, top to bottom:**
1. Header (1): data origin and age, `r refresh  ? help`.
2. Filters (4 rows + border). Strict grid: a 12-character label column, then chips at fixed column stops, so the options line up vertically. Only the selected chip is inverse. The cost row holds the presets, the `‹ +10% ›` stepper (the one place the exact cap is shown) and the $ cap per source.
3. A one-line notice, only when rank-by fell back (e.g. "Your model isn't in CursorBench, so ranking uses Artificial Analysis only").
4. Top-3 cards (7 rows each). Badge and name sit in the top border. Row 1: value, avg gain, avg cost. Rows 2–5 use a fixed grid: label 13 | delta 9 (right) | from 6 (right) | → | to 6 (right). When nothing qualifies, the 1st card shows the diagnosis and a fix button.
5. Best per vendor (1).
6. Ranking table (left) and chart (right). The table takes the width it needs (compact density drops the cost "from", which is in the pinned "you" row) and the chart gets the rest (at least 40 columns).
7. Search bar (1): `› query▏ │ Replacing ● model [role]  AA 32 @ $1.16 · Cursor 40.0% @ $1.40`. Matches open in a popup **above** the bar.
8. Footer (1): role chips `[1 orchestrator] [2 reviewer] [3 coder] [S save as role]`, key hints for the focused panel, or a status toast.

**Alignment rules:** every number is right-aligned in a fixed-width column; scores use one fixed number of decimals per source (0 if every score in the dataset is whole, else 1), costs always 2; `→` columns line up. A test checks the `→`, `.` and `│` positions across all card and table rows at 150×44.

**Responsive rules:**
- Width ≥ 140 and the chart gets ≥ 40 columns: table and chart side by side.
- Otherwise the table fills the width; `g` swaps in the chart (and Tab to the Chart panel shows it).
- With "show non-qualifying" on, the table needs a "Why not" column; if that leaves under 40 columns for the chart, the chart moves behind `g`.
- Height < 36 or width < 105: the top-3 cards collapse to three one-line rows.
- Narrow cards (< 41 inner columns) use short labels (`AA score`, `Cursor $`) on a 9-column label grid.
- Below 80×24: a "terminal too small" message.

**Colours** (`src/render/theme.ts`, dark and light, auto-detected from `COLORFGBG` or set with `--theme`):

| Element | Dark terminal | Light terminal |
|---|---|---|
| Anthropic | `#cc785c` | `#b0583a` |
| OpenAI | near-white | near-black |
| Other vendors | grey | grey |
| Accent text and borders | `#7d9bff` | `#2350d8` |
| Accent fill (with white text) | `#2350d8` | `#2350d8` |
| Better / worse | green `#56c776` / red `#f47067` | darker green / red |

- Selected options show in inverse colours.
- Colours use 24-bit escapes, fall back to 256 colours, and are dropped for `NO_COLOR` or when piped.

## Keybindings and mouse

Focus moves with **Tab / Shift+Tab**: search bar → Filters → Ranking → Chart. Focus starts on the search bar.

| Where | Key | Action |
|---|---|---|
| Search bar | type | fuzzy search; matches pop up above the bar |
| | / | open the popup with recent picks and saved roles |
| | ↑ ↓ / Enter | pick a match / use it as your model |
| | ← → (empty query) | cost cap ±5% |
| | Enter (empty query) | apply the empty-state fix, if any |
| | Esc | clear the query and leave the bar |
| Filters | ↑ ↓ | choose the control (cost cap, vendors, rank by, min gain, capability weight, AA weight) |
| | ← → | change it: cost cap ±5% (−50 … +100, then any), weights ±10%, others cycle |
| | Space / Enter | cycle presets |
| Ranking | ↑ ↓ j k PgUp PgDn | select a row (also marked on the chart) |
| | Enter | use the selected model as yours |
| | x | show / hide non-qualifying models with a "Why not" column |
| Chart | ← → ↑ ↓ or h j k l | pan |
| | a / c | Artificial Analysis / CursorBench |
| | + / - / f / 0 | zoom in / out, fit to your model + top 6, reset |
| outside the search bar | any other printable key | starts a search with that key |
| | 1-9 | load saved role |
| | S | save the current model as a role (1-9 overwrite, n new) |
| | g | narrow layouts: swap table and chart |
| | r / ? / q | refresh / help / quit |
| always | Ctrl+C | quit |

**Mouse** (SGR mode 1000 + 1002 + 1006, enabled on start, disabled on exit, Ctrl+C, SIGTERM, SIGHUP, uncaught errors and unhandled rejections):
- Each frame registers clickable regions `{x, y, w, h, click?, wheel?}` while drawing; an event goes to the topmost region under the pointer (`Screen.hit`). Popups register a blocking region so clicks don't fall through.
- Filters: every chip, the `‹ ›` stepper (±5%), and the weight bars (sets the nearest 10%).
- Search bar: click to focus; click a popup row to use it. Footer: click a role chip to load it, `[S save as role]` to save.
- Cards: click to select that model in the table and chart. Empty state: click the fix button.
- Table: click selects; a second click on the selected row uses it as your model. Wheel scrolls. `x show N non-qualifying` in the bottom border toggles.
- Chart: `AA` / `Cursor` tabs in the top border; `[+] [−] [fit] [reset]` in the bottom border; wheel zooms around the pointer; drag pans; click a dot to select that model.
- Hover is not implemented: mode 1002 only reports motion while a button is down, and mode 1003 (all motion) would cost a redraw per mouse move.
- While mouse mode is on, select text with Option-drag (iTerm2, Terminal.app) or Shift-drag (most other terminals). The help screen says so.

## Ranking (`src/core/rank.ts`)

**Hard filters.** A candidate must pass all of these for every source k it is ranked on: AA, Cursor, or both in Both mode.
- The candidate and the baseline both have data for k.
- cost_k ≤ base_cost_k × (1 + cap/100). `any` means no limit.
- score_k > base_score_k.
- score_k − base_score_k ≥ min gain (in points).

**Per-source gain and saving:**
- gain_k = (cand − base) / base × 100
- save_k = (1 − cand_cost / base_cost) × 100

**Combining the sources:**

| Mode | G (capability gain) | S (cost saving) |
|---|---|---|
| Both | ws·gain_aa + (1−ws)·gain_cb | ws·save_aa + (1−ws)·save_cb |
| Single source k | gain_k | save_k |

- ws is the AA weight (default 0.5).
- **Value** = w·G + (1−w)·S, where w is the capability weight (default 0.7).
- Sort by value, highest first. Ties go to the cheaper model.
- With w = 1 the order is exactly the reviewed mockup's capability-only order. A test checks this.

**Fallback when your model lacks a source.** In Both mode, if the baseline has no score in one source, ranking uses the source it has (`effectiveRank`, `fallbackReason: 'baseline-missing-cb' | 'baseline-missing-aa'`), and the UI shows a notice plus a `Both→AA` chip. If it has neither, nothing can be compared and the result says so. (Before this, a baseline such as GPT-6 Luna · max, which is not in CursorBench, produced an empty ranking in Both mode.)

**Empty-state diagnosis.** When nothing qualifies, `diagnosis` names the first blocker found, in this order, with a one-step fix where possible:
1. Your model is missing the ranked source (fix: rank by the other one).
2. N models score higher but cost more than $X (cheapest: name at $Y, +Z%). Try +Z′% (Z rounded up to the 5% stepper; fix: `{ cap: Z′ }`).
3. Min gain is too high (fix: `{ minGain: 0 }`).
4. The vendor filter hides K qualifying models (fix: `{ scope: 'AOX' }`).
5. Otherwise: no model scores higher.

**Reasons for models that do not qualify** (`code`, `short`): `you: not in Cursor`, `not in Cursor`, `over cap (AA $0.30 > $0.29)`, `lower score (AA)`, `below min gain`. The long `reason` strings are unchanged, because the web app maps them to sentences.

**Outputs:**
- the ranked list
- the best overall, best Anthropic and best OpenAI, with their ranks in that same list
- the $ caps per source
- for every in-scope model that did not qualify, the reason

## Data

`src/data/types.ts`:

```ts
interface Dataset {
  schema: 1;
  fetchedAt: string;              // newest source read (ISO)
  sample: boolean;                // true = bundled sample
  sources: { aa: SourceMeta; cb: SourceMeta };   // label, url, fetchedAt, version?
  models: { name: string; vendor: 'A'|'O'|'X';
            aa: { score: number; cost: number } | null;   // Intelligence Index, USD per task
            cb: { score: number; cost: number } | null }[]; // % solved, USD per task
}
```

**Load order** (`src/data/store.ts`):
1. `--data <file>`
2. `$MODEL_UPGRADE_HOME/dataset.json`, which defaults to `~/.cache/model-upgrade/dataset.json` and is written by refresh
3. the bundled sample (`src/data/sample.ts`, same numbers as the mockup)

The header always says which of these is in use, and its age.

**Refresh** (`src/data/refresh.ts`):
- **Artificial Analysis:**
  - Without a key: fetches `artificialanalysis.ai/models` and parses the embedded Next.js payload (`shortName`, `intelligenceIndex`, `intelligenceIndexCostPerTask.cost.total`).
  - With `AA_API_KEY` set: calls the official API.
- **CursorBench:** uses headless Chromium through the optional `playwright` package and reads the leaderboard table.
- **Name normaliser** (`src/data/normalize.ts`):
  - Maps "Claude Opus 5.5 (low)", "claude-opus-5.5-low", "GPT-6.2 Sol (extra high)" and similar onto a sorted-token + effort key.
  - Names that do not map to exactly one catalog model are reported as unmatched. It never guesses.
  - Known extra spellings go in `src/data/aliases.ts`.
- **Merge:** matched readings replace old ones. Catalog models missing from a read keep their previous values, and refresh says how many. A failed source keeps its old values and date.

## Modules

```
bin/model-upgrade.js        launcher (imports src/cli.ts)
src/cli.ts                  args → interactive app | one-shot | --json | refresh | roles
src/config.ts               roles + default filters (model-upgrade.config.json)
src/core/rank.ts            filters, value score, best per vendor, reasons
src/core/search.ts          fuzzy type-ahead
src/core/format.ts          +17 pts, −36%, $1.16, 1st/2nd/3rd
src/data/{types,sample,store,normalize,aliases,refresh}.ts
src/data/collectors/{artificialAnalysis,cursorBench,types}.ts
src/render/{screen,theme,views,chart,oneshot}.ts   shared by the app and one-shot
src/tui/{state,frame,app}.ts                       state + keys, layout, terminal I/O
test/*.test.ts              node:test (no network)
scripts/frame.ts            renders one app frame as text, for review without a TTY
```
