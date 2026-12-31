/**
 * The ranking core, shared read-only with the terminal app.
 * Relative paths resolve the same on disk (Node, tests) and in the browser (served under /model-upgrade-cli/src/).
 */
export { rank, DEFAULT_OPTIONS, sourcesFor, inScope, chartPoint, delta, overCap, shownChart } from '../../../model-upgrade-cli/src/core/rank.ts';
export type { Cap, ChartKey, Entry, RankBy, RankOptions, RankResult, Scope, SourceDelta, Unranked } from '../../../model-upgrade-cli/src/core/rank.ts';
export { search } from '../../../model-upgrade-cli/src/core/search.ts';
export { MINUS, ORD, num, pct, pts, sgn, shortName } from '../../../model-upgrade-cli/src/core/format.ts';
export { SAMPLE_DATASET } from '../../../model-upgrade-cli/src/data/sample.ts';
export { SOURCE_NAME, VENDOR_NAME } from '../../../model-upgrade-cli/src/data/types.ts';
export type { Dataset, ModelRow, Reading, SourceKey, SourceMeta, Vendor } from '../../../model-upgrade-cli/src/data/types.ts';
