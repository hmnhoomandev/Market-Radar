// Display and statistics constants of the ten metrics (docs/metrics.md §1.5, M6, M8, M9).

/** A share is shown only when its base has at least this many jobs; below it the panel shows counts. */
export const MIN_BASE_SHARE = 10;
/** Rankings show at most this many rows; catch-all rows come last and take no slot. */
export const TOP_N = 15;
/** M6 lists this many language combinations; the rest are grouped as "Other combinations". */
export const TOP_COMBINATIONS = 7;
/** M8 shows this many complete months before the as-of month. */
export const DEMAND_MONTHS = 12;
/** M9: each period needs this many jobs, and an item this many jobs over both periods. */
export const TREND_MIN_PERIOD_JOBS = 30;
export const TREND_MIN_ITEM_JOBS = 10;
/** M9: two-proportion z-test threshold (95%). */
export const TREND_MIN_Z = 1.96;
/** M9: rising and falling items shown per type. */
export const TREND_ROWS = 5;
export const TREND_MONTHS = [3, 6] as const;

/** How the panel footers name a source (radar_pipeline_runs.source of the latest ingest). */
export const SOURCE_LABELS: Readonly<Record<string, string>> = { x28: 'x28 test sample', demo: 'demo data (invented postings)' };
export const SOURCE_LABEL = SOURCE_LABELS.x28;
