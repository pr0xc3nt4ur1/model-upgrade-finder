# Recording the README GIFs

The GIFs in `docs/media/` are generated from the real apps, so they stay accurate after UI changes.

- **Terminal app** (`record-tui.ts`): drives the app's own state and renderer (no terminal needed), draws each frame
  as a terminal window in a headless browser, and turns the frames into GIFs. Captions, the key being pressed and a
  mouse pointer are drawn on top.
- **Web app** (`record-web.ts`): starts the web server, drives the page in a headless browser with a visible pointer and
  captions, records video and converts it to GIFs. Data refresh is stubbed, so no live site is contacted.

Both use the frozen data in `dataset.json` and the roles in `model-upgrade-cli/model-upgrade.config.example.json`,
never your own cache or config.

## Requirements

- Node 23.6 or newer
- [ffmpeg](https://ffmpeg.org) on your PATH
- Playwright, installed in the terminal app's folder:
  `cd model-upgrade-cli && npm i playwright && npx playwright install chromium`

## Run

From the repository root:

```bash
node docs/record/record-tui.ts              # all terminal GIFs
node docs/record/record-tui.ts roles chart  # only scenes whose file name contains these words
node docs/record/record-web.ts              # all web GIFs
```

Scenes are plain lists of steps at the top of each script (`caption`, `type`, `key`, `click`, `hold`), so changing a
recording means editing a few lines.

To refresh the data shown in the GIFs, copy a freshly refreshed `~/.cache/model-upgrade/dataset.json` over `dataset.json`.
