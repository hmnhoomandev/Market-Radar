// The ten dashboard metrics (docs/metrics.md §2). Each takes the shared filter, applies the own-dimension
// rule (§1.3) and returns counts and shares over the universe of resolved values, never over raw x28 values.

import type { Connection } from '../data/db';
import { number, periodLabel } from '../format';
import {
  DEMAND_MONTHS, SOURCE_LABELS, TOP_COMBINATIONS, TOP_N, TREND_MIN_ITEM_JOBS, TREND_MIN_PERIOD_JOBS, TREND_MIN_Z, TREND_ROWS,
} from './constants';
import { sourceName } from '../pipeline/sources';
import {
  combinationKeySql, educationBuckets, educationBucketSql, experienceBuckets, experienceBucketSql, hardSkillRowsSql, jobsCte, monthSql,
  Params, statedLanguagesSql, wideSql, type Dimension, type EducationBucket, type ExperienceBucket, type Filter,
} from './filter';

export type Source = { source: string; asOf: string | null; label: string };
export type MetricResult<T> = {
  data: T;
  /** Jobs in the panel's universe after its filter: the denominator of its shares. */
  base: number;
  source: Source;
  /** Caveats for the panel footer. */
  notes: string[];
};

/** A share from 0 to 1, or null when the base is 0. */
export const share = (count: number, base: number) => (base > 0 ? count / base : null);

/** Months as YYYY-MM. */
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
export function addMonths(month: string, delta: number) {
  const index = monthIndex(month) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
const monthsFrom = (from: string, to: string) => Array.from({ length: Math.max(0, monthIndex(to) - monthIndex(from) + 1) }, (_, index) => addMonths(from, index));

/**
 * The source and as-of date: the snapshot date of the latest successful ingest. The demo database holds one source
 * (lib/sources/demo); the real one can hold several, which the label then names.
 */
export async function metricSource(db: Connection): Promise<Source> {
  const row = (await db.query<{ source: string; as_of: string | null }>(
    "SELECT source, as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND status = 'ok' ORDER BY as_of DESC NULLS LAST, finished_at DESC LIMIT 1")).rows[0];
  const source = row?.source ?? 'x28';
  const loaded = (await db.query<{ source: string }>(
    "SELECT source FROM radar_pipeline_runs WHERE kind = 'ingest' AND status = 'ok' AND source IS NOT NULL GROUP BY source ORDER BY min(finished_at)")).rows;
  const label = loaded.length > 1 ? loaded.map(item => sourceName(item.source)).join(', ') : SOURCE_LABELS[source] ?? sourceName(source);
  return { source, asOf: row?.as_of ?? null, label };
}

/**
 * At most TOP_N rows by count, then label. Catch-all rows ("Other IT", "Other professional skills") take no slot
 * and come last. Rows with a count of 0 are left out.
 */
export function rankRows<T extends { count: number; label: string }>(rows: T[], catchAll: (row: T) => boolean = () => false, limit = TOP_N) {
  const order = (a: T, b: T) => b.count - a.count || a.label.localeCompare(b.label);
  const present = rows.filter(row => row.count > 0);
  return [...present.filter(row => !catchAll(row)).sort(order).slice(0, limit), ...present.filter(catchAll).sort(order)];
}

/** Runs `WITH j AS (filtered jobs) <body>`. */
async function withJobs<T extends object>(db: Connection, filter: Filter, ignore: Dimension[], body: (params: Params) => string, wide = false) {
  const params = new Params();
  const cte = jobsCte(filter, params, ignore, wide);
  return (await db.query<T>(`WITH ${cte} ${body(params)}`, params.values)).rows;
}

async function jobCount(db: Connection, filter: Filter, ignore: Dimension[]) {
  return (await withJobs<{ n: number }>(db, filter, ignore, () => 'SELECT count(*)::int AS n FROM j'))[0].n;
}

/**
 * The own-dimension rule (§1.3): a chart ignores its own filter only while it shows every chosen value among its
 * rows, so that the choice can be compared. Otherwise (a tool chosen, programming languages listed) it follows it.
 */
export const listsChoice = (chosen: string[], rows: { id: string }[]) => chosen.every(value => rows.some(row => row.id === value));

const result = <T>(data: T, base: number, source: Source, notes: string[] = []): MetricResult<T> => ({ data, base, source, notes });

/** Says why some jobs are not in a share or a comparison. */
export const narrowNote = (count: number) => `${number(count)} beginner-only ${count === 1 ? 'download is' : 'downloads are'} left out, so shares describe the market.`;

/** How many jobs of the selection come only from such downloads. */
async function narrowCount(db: Connection, filter: Filter, ignore: Dimension[]) {
  return (await withJobs<{ n: number }>(db, filter, ignore, () => `SELECT count(*) FILTER (WHERE NOT (${wideSql('j')}))::int AS n FROM j`))[0].n;
}

// M1 -------------------------------------------------------------------------------------------------

export type PostingsData = {
  total: number;
  /** The counts by beginner status, and their base: without the jobs of beginners-only downloads. */
  entry: number; notEntry: number; unknown: number; entryShare: number | null; unknownShare: number | null;
};

/**
 * M1. `total` applies the whole filter; the entry-level counts use the filter without `entry`, so that the card
 * keeps showing the entry-level share of the wider selection. The base is that wider selection.
 */
export async function postingsMetric(db: Connection, filter: Filter): Promise<MetricResult<PostingsData>> {
  const [row] = await withJobs<{ base: number; entry: number; not_entry: number; unknown: number; every: number; every_entry: number }>(db, filter, ['entry'], () => `
    SELECT count(*) FILTER (WHERE wide)::int AS base, count(*) FILTER (WHERE wide AND is_entry_level IS TRUE)::int AS entry,
      count(*) FILTER (WHERE wide AND is_entry_level IS FALSE)::int AS not_entry, count(*) FILTER (WHERE wide AND is_entry_level IS NULL)::int AS unknown,
      count(*)::int AS every, count(*) FILTER (WHERE is_entry_level IS TRUE)::int AS every_entry
    FROM (SELECT j.*, ${wideSql('j')} AS wide FROM j) k`);
  const notes = filter.dropped.length ? [`Unknown filter values ignored: ${filter.dropped.join(', ')}`] : [];
  if (row.every > row.base) notes.push(narrowNote(row.every - row.base));
  return result({
    total: filter.entry ? row.every_entry : row.every, entry: row.entry, notEntry: row.not_entry, unknown: row.unknown,
    entryShare: share(row.entry, row.base), unknownShare: share(row.unknown, row.base),
  }, row.base, await metricSource(db), notes);
}

// M2 -------------------------------------------------------------------------------------------------

export type CantonsData = { cantons: { code: string; label: string; count: number; share: number | null }[]; unknown: number };

/** M2. Every canton, also with count 0; a job counts once in each canton it lists, so shares can add up to more than 100%. */
export async function cantonsMetric(db: Connection, filter: Filter): Promise<MetricResult<CantonsData>> {
  const [totals] = await withJobs<{ base: number; unknown: number; multi: number }>(db, filter, ['canton'], () => `
    SELECT count(*)::int AS base,
      count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = j.id))::int AS unknown,
      count(*) FILTER (WHERE 'multi_region' = ANY(j.quality_flags))::int AS multi
    FROM j`);
  const rows = await withJobs<{ code: string; label: string; count: number }>(db, filter, ['canton'], () => `
    SELECT c.code, c.label, count(j.id)::int AS count
    FROM radar_cantons c LEFT JOIN radar_job_locations l ON l.canton = c.code LEFT JOIN j ON j.id = l.job_id
    GROUP BY c.code, c.label ORDER BY count(j.id) DESC, c.code`);
  const notes: string[] = [];
  if (totals.multi) notes.push(`${totals.multi} ${totals.multi === 1 ? 'job lists' : 'jobs list'} more than 3 cantons.`);
  if (rows.reduce((sum, row) => sum + row.count, 0) + totals.unknown > totals.base) {
    notes.push('A job in several cantons counts in each.');
  }
  if (rows.some(row => row.code === 'LI' && row.count)) notes.push('Liechtenstein is not on the map.');
  return result({
    cantons: rows.map(row => ({ ...row, share: share(row.count, totals.base) })), unknown: totals.unknown,
  }, totals.base, await metricSource(db), notes);
}

// M3 -------------------------------------------------------------------------------------------------

/** `entryBase`: the jobs of the role that `entryShare` is a share of (without beginners-only downloads). */
export type RoleRow = { id: string | null; label: string; count: number; share: number | null; entryShare: number | null; entryBase: number };
export type RolesData = { rows: RoleRow[] };

/** M3. Role families. */
export async function rolesMetric(db: Connection, filter: Filter): Promise<MetricResult<RolesData>> {
  const source = await metricSource(db);
  type Raw = { id: string | null; label: string; catch_all: boolean; count: number; entry: number; wide: number };
  const toRows = (raw: Raw[], base: number) => rankRows(raw, row => row.catch_all).map(row => ({
    id: row.id, label: row.label, count: row.count, share: share(row.count, base), entryShare: share(row.entry, row.wide), entryBase: row.wide,
  }));
  const base = await jobCount(db, filter, ['role']);
  const raw = await withJobs<Raw>(db, filter, ['role'], () => `
    SELECT f.id, f.label_en AS label, f.catch_all, count(*)::int AS count, count(*) FILTER (WHERE j.is_entry_level IS TRUE AND ${wideSql('j')})::int AS entry,
      count(*) FILTER (WHERE ${wideSql('j')})::int AS wide
    FROM j JOIN radar_role_family_catalog f ON f.id = j.role_family_id WHERE f.is_it GROUP BY f.id, f.label_en, f.catch_all`);
  return result({ rows: toRows(raw, base) }, base, source);
}

// M4 -------------------------------------------------------------------------------------------------

export const OTHER_PROFESSIONAL = 'tech:cat-other-professional';
export type SkillRow = { id: string; label: string; count: number; share: number | null; required: number };
export type HardSkillsData = { level: 'category' | 'skill' | 'tool'; parent: { id: string; label: string; parentId: string | null } | null; rows: SkillRow[] };

/**
 * M4. Categories; with exactly one hard skill selected, its children (a category's skills, a skill's tools),
 * or its siblings when it has none, so that a selected tool stays in view.
 */
export async function hardSkillsMetric(db: Connection, filter: Filter): Promise<MetricResult<HardSkillsData>> {
  type Node = { id: string; label: string; level: string | null; parent_id: string | null; children: number };
  const node = async (id: string) => (await db.query<Node>(`
    SELECT k.id, radar_label(k.label_en) AS label, k.level, k.parent_id,
      (SELECT count(*)::int FROM radar_skills c WHERE c.parent_id = k.id AND c.kind = 'hard') AS children
    FROM radar_skills k WHERE k.id = $1`, [id])).rows[0];
  let parent: Node | undefined;
  if (filter.skill.length === 1) {
    const selected = await node(filter.skill[0]);
    parent = selected?.children ? selected : selected?.parent_id ? await node(selected.parent_id) : undefined;
  }
  const level = !parent ? 'category' : parent.level === 'category' ? 'skill' : 'tool';
  const counted = (ignore: Dimension[]) => withJobs<{ id: string; label: string; count: number; required: number }>(db, filter, ignore, params => `
    SELECT k.id, radar_label(k.label_en) AS label, count(DISTINCT h.job_id)::int AS count,
      count(DISTINCT h.job_id) FILTER (WHERE h.requirement = 'required')::int AS required
    FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id
    WHERE ${parent ? `k.parent_id = ${params.add(parent.id)}` : "k.level = 'category' AND k.parent_id IS NULL"}
    GROUP BY k.id, k.label_en`);
  let ignore: Dimension[] = ['skill'];
  let ranked = rankRows(await counted(ignore), row => row.id === OTHER_PROFESSIONAL);
  if (!listsChoice(filter.skill, ranked) || filter.skillMatch === 'all' && filter.skill.length > 1) {
    ignore = [];
    ranked = rankRows(await counted(ignore), row => row.id === OTHER_PROFESSIONAL);
  }
  const base = await jobCount(db, filter, ignore);
  const rows = ranked.map(row => ({ ...row, share: share(row.count, base) }));
  return result({ level, parent: parent ? { id: parent.id, label: parent.label, parentId: parent.parent_id } : null, rows }, base, await metricSource(db));
}

// M5 -------------------------------------------------------------------------------------------------

export type SoftSkillsData = { rows: { id: string; label: string; count: number; share: number | null }[] };

/** M5. A soft skill counts once per job, whatever its origins; no hierarchy, no inference. */
export async function softSkillsMetric(db: Connection, filter: Filter): Promise<MetricResult<SoftSkillsData>> {
  const counted = (ignore: Dimension[]) => withJobs<{ id: string; label: string; count: number }>(db, filter, ignore, () => `
    SELECT k.id, radar_label(k.label_en) AS label, count(DISTINCT s.job_id)::int AS count
    FROM radar_job_skills s JOIN j ON j.id = s.job_id JOIN radar_skills k ON k.id = s.skill_id
    WHERE k.kind = 'soft' AND s.origin <> 'inferred' GROUP BY k.id, k.label_en`);
  let ignore: Dimension[] = ['soft'];
  let ranked = rankRows(await counted(ignore));
  if (!listsChoice(filter.soft, ranked)) {
    ignore = [];
    ranked = rankRows(await counted(ignore));
  }
  const base = await jobCount(db, filter, ignore);
  return result({ rows: ranked.map(row => ({ ...row, share: share(row.count, base) })) }, base, await metricSource(db));
}

// M6 -------------------------------------------------------------------------------------------------

export const languageLevelBuckets = ['A1-A2', 'B1', 'B2', 'C1-C2', 'unknown'] as const;
/** The languages whose level the panel lists. */
export const levelLanguages = ['de', 'en', 'fr'] as const;
export type LevelLanguage = typeof levelLanguages[number];
export type LevelRows = { level: typeof languageLevelBuckets[number]; count: number; share: number | null }[];
export type LanguagesData = {
  combinations: { key: string; label: string; count: number; share: number | null }[];
  germanNotRequired: { count: number; base: number; share: number | null };
  noneStated: number;
  /** Per language, the largest level first; "not stated" last. `approximate`: some levels come from the source. */
  levels: Record<LevelLanguage, { rows: LevelRows; approximate: boolean }>;
};

/**
 * M6. Combinations of stated languages (required, or with unknown requirement); the 7 largest, then "Other
 * combinations", then "no required language stated".
 */
export async function languagesMetric(db: Connection, filter: Filter): Promise<MetricResult<LanguagesData>> {
  const counted = (ignore: Dimension[]) => withJobs<{ key: string; count: number }>(db, filter, ignore, () =>
    `SELECT key, count(*)::int AS count FROM (SELECT ${combinationKeySql('j')} AS key FROM j) k GROUP BY key`);
  // A chosen combination stays comparable while it has a row of its own (the largest ones and "none").
  let keys = await counted(['langset']);
  const shown = [...keys.filter(row => row.key !== 'none').sort((a, b) => b.count - a.count).slice(0, TOP_COMBINATIONS), { key: 'none' }];
  if (!listsChoice(filter.langset, shown.map(row => ({ id: row.key })))) keys = await counted([]);
  const base = keys.reduce((sum, row) => sum + row.count, 0);
  const labels = new Map((await db.query<{ code: string; label: string }>('SELECT code, label_en AS label FROM radar_languages')).rows.map(row => [row.code, row.label]));
  const label = (key: string) => key.split('+').map(code => labels.get(code) ?? code).join(' + ');
  const stated = keys.filter(row => row.key !== 'none')
    .map(row => ({ key: row.key, label: label(row.key), count: row.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const noneStated = keys.find(row => row.key === 'none')?.count ?? 0;
  const rest = stated.slice(TOP_COMBINATIONS).reduce((sum, row) => sum + row.count, 0);
  const combinations = [
    ...stated.slice(0, TOP_COMBINATIONS),
    ...(rest ? [{ key: 'other', label: 'Other combinations', count: rest }] : []),
    ...(noneStated ? [{ key: 'none', label: 'no required language stated', count: noneStated }] : []),
  ].map(row => ({ ...row, share: share(row.count, base) }));
  const statedJobs = base - noneStated;
  const withoutGerman = stated.filter(row => !row.key.split('+').includes('de')).reduce((sum, row) => sum + row.count, 0);

  const found = await withJobs<{ language: LevelLanguage; level: typeof languageLevelBuckets[number]; count: number; from_source: number }>(db, filter, [], params => `
    SELECT s.language, CASE WHEN s.min_level IN ('A1','A2') THEN 'A1-A2' WHEN s.min_level IN ('B1','B2') THEN s.min_level
                WHEN s.min_level IN ('C1','C2') THEN 'C1-C2' ELSE 'unknown' END AS level,
      count(*)::int AS count,
      count(*) FILTER (WHERE (SELECT l.origin FROM radar_job_languages l
        WHERE l.job_id = s.job_id AND l.language = s.language AND l.min_level IS NOT NULL
        ORDER BY CASE l.origin WHEN 'manual' THEN 0 WHEN 'ai' THEN 1 ELSE 2 END LIMIT 1) = 'source')::int AS from_source
    FROM (${statedLanguagesSql}) s JOIN j ON j.id = s.job_id WHERE s.language = ANY(${params.add([...levelLanguages])}::text[]) GROUP BY 1, 2`);
  const levelsOf = (language: LevelLanguage) => {
    const own = found.filter(row => row.language === language);
    const jobs = own.reduce((sum, row) => sum + row.count, 0);
    const rows = languageLevelBuckets.map(level => {
      const count = own.find(row => row.level === level)?.count ?? 0;
      return { level, count, share: share(count, jobs) };
    }).sort((a, b) => Number(a.level === 'unknown') - Number(b.level === 'unknown') || b.count - a.count);
    return { rows, approximate: own.some(row => row.from_source) };
  };
  return result({
    combinations,
    germanNotRequired: { count: withoutGerman, base: statedJobs, share: share(withoutGerman, statedJobs) },
    noneStated,
    levels: { de: levelsOf('de'), en: levelsOf('en'), fr: levelsOf('fr') },
  }, base, await metricSource(db));
}

// M7 -------------------------------------------------------------------------------------------------

export type EmployersData = { rows: { id: string; label: string; count: number; share: number | null; isAgency: boolean }[]; agencyShare: number | null };

/** M7. Direct employers by default; the panel switch (`employers=all`) lists agency jobs too. */
export async function employersMetric(db: Connection, filter: Filter): Promise<MetricResult<EmployersData>> {
  const counted = (ignore: Dimension[]) => withJobs<{ id: string; label: string; count: number; is_agency: boolean }>(db, filter, ignore, () => `
    SELECT c.id, c.name AS label, count(*)::int AS count, bool_or(j.via_agency) OR c.is_agency AS is_agency
    FROM j JOIN radar_employers c ON c.company_id = j.company_id
    ${filter.employersWithAgencies ? '' : 'WHERE NOT j.via_agency'} GROUP BY c.id, c.name, c.is_agency`);
  let ignore: Dimension[] = ['company'];
  let ranked = rankRows(await counted(ignore));
  if (!listsChoice(filter.company, ranked)) {
    ignore = [];
    ranked = rankRows(await counted(ignore));
  }
  const [totals] = await withJobs<{ base: number; agency: number }>(db, filter, ignore, () =>
    'SELECT count(*)::int AS base, count(*) FILTER (WHERE via_agency)::int AS agency FROM j');
  const notes = !filter.employersWithAgencies && totals.agency
    ? [`Direct employers only: ${totals.agency} ${totals.agency === 1 ? 'job' : 'jobs'} posted through agencies ${totals.agency === 1 ? 'is' : 'are'} not listed.`] : [];
  return result({
    rows: ranked.map(row => ({ id: row.id, label: row.label, count: row.count, share: share(row.count, totals.base), isAgency: row.is_agency })),
    agencyShare: share(totals.agency, totals.base),
  }, totals.base, await metricSource(db), notes);
}

// M8 -------------------------------------------------------------------------------------------------

export type Period = { from: string; to: string; count: number };
export type DemandData = {
  months: { month: string; count: number; partial: boolean }[];
  earlier: number;
  change: { period: Period; previous: Period; delta: number; pct: number | null } | null;
};
export const SNAPSHOT_CAVEAT = 'Snapshot data: older months hold only postings still online.';

/**
 * M8. The 12 complete months before the as-of month (extended back to a selected start), the as-of month as a
 * partial bar, and older jobs in one "earlier" bar. The change compares the selected period, or the last
 * complete month, with the period of equal length just before it.
 */
export async function demandMetric(db: Connection, filter: Filter): Promise<MetricResult<DemandData>> {
  const source = await metricSource(db);
  const counts = await withJobs<{ month: string; count: number }>(db, filter, ['period'], () =>
    `SELECT ${monthSql('j')} AS month, count(*)::int AS count FROM j GROUP BY 1`);
  const base = counts.reduce((sum, row) => sum + row.count, 0);
  if (!source.asOf) return result({ months: [], earlier: 0, change: null }, base, source, [SNAPSHOT_CAVEAT]);
  const asOfMonth = source.asOf.slice(0, 7);
  const lastComplete = addMonths(asOfMonth, -1);
  let start = addMonths(asOfMonth, -DEMAND_MONTHS);
  if (filter.from && filter.from < start) start = filter.from;
  const n = (from: string, to: string) => counts.filter(row => row.month >= from && row.month <= to).reduce((sum, row) => sum + row.count, 0);
  // The bars count every job; the comparison of two periods leaves out beginners-only downloads.
  const compared = await withJobs<{ month: string; count: number }>(db, filter, ['period'], () =>
    `SELECT ${monthSql('j')} AS month, count(*)::int AS count FROM j GROUP BY 1`, true);
  const c = (from: string, to: string) => compared.filter(row => row.month >= from && row.month <= to).reduce((sum, row) => sum + row.count, 0);
  const months = monthsFrom(start, asOfMonth).map(month => ({ month, count: n(month, month), partial: month === asOfMonth }));
  const earlier = counts.filter(row => row.month < start).reduce((sum, row) => sum + row.count, 0);

  let from = lastComplete;
  let to = lastComplete;
  if (filter.from && filter.to) [from, to] = [filter.from, filter.to];
  else if (filter.from) [from, to] = [filter.from, filter.from > lastComplete ? filter.from : lastComplete];
  else if (filter.to) [from, to] = [filter.to, filter.to];
  const length = monthIndex(to) - monthIndex(from) + 1;
  const period = { from, to, count: c(from, to) };
  const previous = { from: addMonths(from, -length), to: addMonths(from, -1), count: 0 };
  previous.count = c(previous.from, previous.to);
  const delta = period.count - previous.count;
  const narrow = base - compared.reduce((sum, row) => sum + row.count, 0);
  return result({ months, earlier, change: { period, previous, delta, pct: previous.count ? delta / previous.count : null } }, base, source,
    narrow ? [SNAPSHOT_CAVEAT, `In the comparison: ${narrowNote(narrow)}`] : [SNAPSHOT_CAVEAT]);
}

// M9 -------------------------------------------------------------------------------------------------

export type TrendRow = { id: string; label: string; k0: number; k1: number; p0: number; p1: number; change: number; z: number };
export type TrendsData = {
  periods: { p0: { from: string; to: string }; p1: { from: string; to: string }; n0: number; n1: number };
  roles: { rising: TrendRow[]; falling: TrendRow[] };
  skills: { rising: TrendRow[]; falling: TrendRow[] };
  status: 'ok' | 'base-too-small';
};

/** Two-proportion z-test of p1 against p0; null when both shares are 0 or 1. */
export function zScore(k0: number, n0: number, k1: number, n1: number) {
  const pooled = (k0 + k1) / (n0 + n1);
  const spread = Math.sqrt(pooled * (1 - pooled) * (1 / n0 + 1 / n1));
  return spread > 0 ? (k1 / n1 - k0 / n0) / spread : null;
}

/**
 * M9. Role families and hard skills (skill level) whose share changed between P0 and P1, the last N complete
 * months; shown only with enough jobs and a significant change.
 */
/** The two periods M9 compares: the last `months` complete months (p1) and as many before (p0). */
export function trendPeriods(asOf: string | null, months: number) {
  const asOfMonth = (asOf ?? '1970-01-01').slice(0, 7);
  return {
    p0: { from: addMonths(asOfMonth, -2 * months), to: addMonths(asOfMonth, -months - 1) },
    p1: { from: addMonths(asOfMonth, -months), to: addMonths(asOfMonth, -1) },
  };
}

export async function trendsMetric(db: Connection, filter: Filter): Promise<MetricResult<TrendsData>> {
  const source = await metricSource(db);
  const { p0, p1 } = trendPeriods(source.asOf, filter.trendMonths);
  const periodSql = (params: Params) => `p AS (SELECT j.*, CASE
      WHEN ${monthSql('j')} BETWEEN ${params.add(p0.from)} AND ${params.add(p0.to)} THEN 0
      WHEN ${monthSql('j')} BETWEEN ${params.add(p1.from)} AND ${params.add(p1.to)} THEN 1 END AS period FROM j)`;
  const [sizes] = await withJobs<{ n0: number; n1: number }>(db, filter, ['period'], params => `, ${periodSql(params)}
    SELECT count(*) FILTER (WHERE period = 0)::int AS n0, count(*) FILTER (WHERE period = 1)::int AS n1 FROM p`, true);
  const { n0, n1 } = sizes;
  const empty = { rising: [], falling: [] };
  const narrow = await narrowCount(db, filter, ['period']);
  const notes = narrow ? [SNAPSHOT_CAVEAT, narrowNote(narrow)] : [SNAPSHOT_CAVEAT];
  const data: TrendsData = { periods: { p0, p1, n0, n1 }, roles: empty, skills: empty, status: 'base-too-small' };
  if (!source.asOf || n0 < TREND_MIN_PERIOD_JOBS || n1 < TREND_MIN_PERIOD_JOBS) {
    const short = n0 < TREND_MIN_PERIOD_JOBS ? p0 : p1;
    notes.unshift(`Not enough postings in ${periodLabel(short.from, short.to)} to compare (at least ${TREND_MIN_PERIOD_JOBS} per period).`);
    return result(data, n0 + n1, source, notes);
  }
  type Raw = { id: string; label: string; k0: number; k1: number };
  const roles = await withJobs<Raw>(db, filter, ['period'], params => `, ${periodSql(params)}
    SELECT f.id, f.label_en AS label, count(*) FILTER (WHERE p.period = 0)::int AS k0, count(*) FILTER (WHERE p.period = 1)::int AS k1
    FROM p JOIN radar_role_family_catalog f ON f.id = p.role_family_id WHERE p.period IS NOT NULL GROUP BY f.id, f.label_en`, true);
  const skills = await withJobs<Raw>(db, filter, ['period'], params => `, ${periodSql(params)}
    SELECT k.id, radar_label(k.label_en) AS label, count(DISTINCT h.job_id) FILTER (WHERE p.period = 0)::int AS k0,
      count(DISTINCT h.job_id) FILTER (WHERE p.period = 1)::int AS k1
    FROM p JOIN (${hardSkillRowsSql}) h ON h.job_id = p.id JOIN radar_skills k ON k.id = h.skill_id
    WHERE k.level = 'skill' AND p.period IS NOT NULL GROUP BY k.id, k.label_en`, true);
  const changes = (raw: Raw[]) => {
    const rows = raw.flatMap(row => {
      const z = zScore(row.k0, n0, row.k1, n1);
      if (row.k0 + row.k1 < TREND_MIN_ITEM_JOBS || z === null || Math.abs(z) < TREND_MIN_Z) return [];
      const [share0, share1] = [row.k0 / n0, row.k1 / n1];
      return [{ ...row, p0: share0, p1: share1, change: share1 - share0, z }];
    });
    return {
      rising: rows.filter(row => row.change > 0).sort((a, b) => b.change - a.change || a.label.localeCompare(b.label)).slice(0, TREND_ROWS),
      falling: rows.filter(row => row.change < 0).sort((a, b) => a.change - b.change || a.label.localeCompare(b.label)).slice(0, TREND_ROWS),
    };
  };
  return result({ ...data, roles: changes(roles), skills: changes(skills), status: 'ok' }, n0 + n1, source, notes);
}

// M10 ------------------------------------------------------------------------------------------------

export type EntryBarrierData = {
  experience: { bucket: ExperienceBucket; count: number; share: number | null }[];
  education: { bucket: EducationBucket; count: number; share: number | null }[];
};

/** M10. Minimum experience and minimum accepted education, in buckets that each add up to the base. */
export async function entryBarrierMetric(db: Connection, filter: Filter): Promise<MetricResult<EntryBarrierData>> {
  // Each of the two lists ignores its own filter only, so that it follows the other one.
  const counted = async <B extends string>(own: Dimension, bucketSql: string, buckets: readonly B[]) => {
    const found = await withJobs<{ bucket: B; count: number }>(db, filter, [own], () =>
      `SELECT bucket, count(*)::int AS count FROM (SELECT (${bucketSql}) AS bucket FROM j) b GROUP BY bucket`);
    const base = found.reduce((sum, row) => sum + row.count, 0);
    return { base, rows: buckets.map(bucket => {
      const count = found.find(row => row.bucket === bucket)?.count ?? 0;
      return { bucket, count, share: share(count, base) };
    }) };
  };
  const experience = await counted('exp', experienceBucketSql('j'), experienceBuckets);
  const education = await counted('edu', educationBucketSql('j'), educationBuckets);
  return result({ experience: experience.rows, education: education.rows },
    (filter.barrierView === 'education' ? education : experience).base, await metricSource(db));
}

// All ------------------------------------------------------------------------------------------------

/** The ten panels of the Overview, one after another (PGlite serves one query at a time anyway). */
export async function allMetrics(db: Connection, filter: Filter) {
  return {
    postings: await postingsMetric(db, filter),
    cantons: await cantonsMetric(db, filter),
    roles: await rolesMetric(db, filter),
    hardSkills: await hardSkillsMetric(db, filter),
    softSkills: await softSkillsMetric(db, filter),
    languages: await languagesMetric(db, filter),
    employers: await employersMetric(db, filter),
    demand: await demandMetric(db, filter),
    trends: await trendsMetric(db, filter),
    entryBarrier: await entryBarrierMetric(db, filter),
  };
}
