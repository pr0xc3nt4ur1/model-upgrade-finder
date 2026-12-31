# Web app: AI labs and search on the chart and full ranking

Jira: N/A
Date: 2026-12-31
Status: Implemented 2026-12-31 — historical snapshot, not maintained
Last reviewed: 2026-12-31

## Problem

With about 150 models, finding one on the chart means hovering dot after dot. The chart only separates
Anthropic, OpenAI and "other", and the full ranking does not show where every model sits or let you narrow it
by name.

## Approach

Additions to the web app. Every existing control stays as it is: the sidebar, the top 3 cards, the Blend,
Artificial Analysis and CursorBench tabs, zoom, Fit to my options, Show all, Full screen, and the
"Ranked only" / "Also show the rest" switch. The terminal app and the ranking rules do not change.

## Design

### Labs

- Each model has a lab. The lab name and colour come from Artificial Analysis's creator records, stored in the
  dataset as an optional field. A model that only CursorBench lists takes the lab of its model family. A model
  with no known lab is "Other".
- Anthropic, OpenAI, Google and Meta chips show first. "+N more labs" opens the rest. Only labs with a model
  on the current chart are listed, each with its model count.
- The chips affect the chart only. The top 3 and the ranking do not change.
- Until a chip is clicked, visibility follows the vendor scope buttons. Changing the scope resets the chips.
- A search also reveals matching models that only the vendor scope hides. A lab switched off with its chip
  stays hidden.

### Search fields

The chart and the full ranking each have their own field, with the same behaviour.

- A comma or Enter turns the typed text into a removable tag.
- Tags add up: a model matching any tag matches. Words within one tag must all match.
- The text still being typed counts as a tag.
- × removes a tag, Backspace in an empty field removes the last one, Escape clears the field.
- The chart field matches model and lab names. The ranking filter matches model names.

### Full ranking

With "Also show the rest", the models that beat yours within your limits keep their positions. The others
with both benchmarks are numbered after them, ordered by value score. Models with only one of the two
benchmarks are listed last without a position. With "Rank by" set to one benchmark, only that benchmark is
needed for a position.

## Acceptance Criteria

- When a lab chip is clicked, the system shall hide or show that lab's dots and leave the top 3 and the full
  ranking unchanged.
- When a lab chip is Shift-clicked, the system shall show only that lab's dots.
- When the vendor scope changes, the system shall reset the lab chips to match it.
- While the chart search has at least one term, the system shall ring the matching dots, draw the others at
  0.08 opacity, hide the top-3 badges and arrows, and show the match count.
- When a matching dot has no free space beside it, the system shall omit its label rather than place the label
  away from the dot.
- When "Zoom to matches" is pressed, the system shall fit the view to the matches and your model. Pressing it
  again shall restore the whole chart.
- When the user types `gemini,opus high`, the system shall match every model whose text contains "gemini", and
  every model whose text contains both "opus" and "high".
- When all terms are removed, the system shall restore the unfiltered chart or ranking.
- While the ranking filter is active, the system shall keep each model's position from the unfiltered ranking.
- If no model matches the ranking filter, then the system shall say so in the table.

## Out of Scope

- Terminal app changes.
- Changing how models are scored or ranked.
- Remembering search tags or lab choices between visits.

## Risks & Open Questions

- Resolved: each model record in the Artificial Analysis page data is followed by its creator record (name and
  colour). Models listed only on CursorBench take the lab of their family name.
- Deferred: the dataset schema gains an optional field, so cached datasets without it must still load.

## Testing

- Unit tests for term matching, lab assignment and ranking positions.
- A browser check of the chips, both search fields and every existing control.
