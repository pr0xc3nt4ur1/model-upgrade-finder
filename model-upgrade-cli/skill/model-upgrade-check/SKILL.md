---
name: model-upgrade-check
description: Checks whether newer LLMs beat the models used in each saved role (orchestrator, reviewer, coder…) at the same or lower cost per task, using Artificial Analysis and CursorBench data. Use when asked to check for model upgrades, whether a newer Claude/GPT model is worth switching to, or to run the periodic model-upgrade review. Reports same-vendor upgrades only unless asked otherwise.
---

# Model upgrade check

Runs the local `model-upgrade` CLI and reports which roles could move to a better model from the **same vendor** without paying more than the allowed cost increase.

## Setup (once)

The skill calls the `model-upgrade` command. If `model-upgrade --help` fails, install it from a clone of this repository (Node 23.6 or later):

```bash
cd model-upgrade-cli && npm link
```

For live CursorBench figures also run `npm i playwright && npx playwright install chromium` there. Without it the check still runs, on saved CursorBench figures.

## Start with the help

Run this first to see everything the tool can do, with every command and flag:

```bash
model-upgrade --help
```

It lists the commands an agent uses (`check`, `models`, `refresh`, `roles`) and the interactive app the user opens themselves (`model-upgrade` with no arguments). Treat `--help` as the source of truth: if a flag below is missing from it, the installed version is older, so use what `--help` shows.

## Run it

```bash
model-upgrade check --refresh
```

- `--refresh` re-reads Artificial Analysis and CursorBench first (takes ~30–60 s; CursorBench opens a hidden browser). If it fails, the check still runs on the last saved data and says so.
- Add `--json` if you need to process the result; the default is Markdown tables, ready to read.
- One role: `--role coder`. Ad-hoc models: `check "opus 5.5 low" "gpt-6 luna max"` (each quoted string is "model + effort").
- Rules (defaults come from the user's config): `--cap 10` max cost increase per task in %, `--gain 0` minimum points gained, `--rank both|aa|cb`, `--weight 70` capability vs savings (%).

## Find model names

Before checking a model the user names, confirm the tool knows it:

```bash
model-upgrade models               # every model · effort, with scores and costs
model-upgrade models "sonnet 5.6"   # search
model-upgrade models --vendors A --json
```

`--vendors`: A = Anthropic, O = OpenAI, X = other. Use the exact names from this list with `check`. If the model isn't listed, tell the user; don't substitute a similar one.

Do not change the rules unless the user asks. Never edit `model-upgrade.config.json` or change roles yourself: switching models is the user's decision.

## Read the output

- **Same vendor** table: the recommendation. A row with a model in bold is an upgrade; `keep` means nothing qualified, followed by the reason.
- **Any vendor** table: for reference only (usually the best OpenAI or Anthropic alternative).
- Columns: `pts` = benchmark points gained (Intelligence Index out of 100; CursorBench % of tasks solved). Cost % = change in cost per task; negative is cheaper. Value = the ranking score (higher is better).
- `WARNING` lines: data is sample or older than 14 days. Say so in the report.
- JSON: `upgradesFound` counts same-vendor upgrades; each `results[]` item has `current`, `sameVendor`, `anyVendor` (null when none) and `note`.

## Report back

Keep it short. If `upgradesFound` is 0: one line, e.g. "No same-vendor upgrades (data from 23 Dec 2026)." Otherwise, one line per role that can upgrade:

> **coder**: GPT-6 Luna · max → GPT-6.1 Terra · high: +12 pts Intelligence, +5.1 pts CursorBench, AA cost −8%, Cursor cost +4%.

Then the data date, and any WARNING. Mention a different-vendor pick only if the user asked for it or it is clearly better (e.g. ≥ +10 pts and cheaper on both sources), labelled as "other vendor". Do not switch anything; the user decides.

## If it fails

- `Playwright not installed`: CursorBench stays on saved figures; report it, don't install anything yourself.
- `unknown role` / model not found: list the known roles (`model-upgrade roles`) and report it.
