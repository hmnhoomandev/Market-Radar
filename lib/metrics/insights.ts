// The Overview's key figures, insight cards and technologies panel (docs/insights-plan.md I1–I7). Like the
// panels of docs/metrics.md they take the shared filter and count over the universe of resolved values.

import type { Connection } from '../data/db';
import { MIN_BASE_SHARE, TOP_N } from './constants';
import { addMonths, allMetrics, listsChoice, metricSource, rankRows, share, type MetricResult } from './index';
import { levelBuckets, type LevelBucket, hardSkillRowsSql, jobsCte, monthSql, Params, wideSql, statedLanguagesSql, type Dimension, type Filter } from './filter';

export const PROGRAMMING = 'tech:cat-programming';
/** SQL sits under Databases in the catalogue, but people look for it as a language (I4). */
export const SQL = 'tech:sql';
/** Tools under Methods are methods and certificates (Scrum, ITIL, PRINCE2), not programs, so they are no tools here. */
const METHODS = 'tech:cat-methods';
/** Changes compare this many complete months with as many before (I7). */
export const CHANGE_MONTHS = 3;
/** "What to learn", "Who hires beginners": the first and the next ones. */
const INSIGHT_ROWS = 3;

export type TechView = Filter['techView'];
/** Skills of a technology view over radar_skills `k`: programming languages and SQL, or tools without methods. */
export const technologySql = (view: TechView | 'both') => {
  const languages = `(k.parent_id = '${PROGRAMMING}' OR k.id = '${SQL}')`;
  const tools = `(k.level = 'tool' AND NOT EXISTS (SELECT 1 FROM radar_skills p WHERE p.id = k.parent_id AND p.parent_id = '${METHODS}'))`;
  return view === 'languages' ? languages : view === 'tools' ? tools : `(${languages} OR ${tools})`;
};
/** The short name of a technology: the catalogue calls SQL "SQL / relational databases". */
export const technologyLabel = (id: string, label: string) => (id === SQL ? 'SQL' : label);

async function rows<T extends object>(db: Connection, filter: Filter, ignore: Dimension[], body: (params: Params) => string, wide = false) {
  const params = new Params();
  const cte = jobsCte(filter, params, ignore, wide);
  return (await db.query<T>(`WITH ${cte} ${body(params)}`, params.values)).rows;
}

// Key figures --------------------------------------------------------------------------------------------

export type Span = { from: string; to: string };
/** A count now and in the period before; shares with their bases. */
export type Change = { now: number; before: number };
export type ShareChange = { now: number | null; before: number | null; baseNow: number; baseBefore: number };
export type HighlightsData = {
  /** The compared periods: the selected period, or the last CHANGE_MONTHS complete months, and as many before. */
  periods: { now: Span; before: Span; selected: boolean };
  jobs: { total: number; created: Change };
  /** Direct employers: agencies post for clients that stay unnamed. */
  employers: { total: number; posting: Change };
  entry: { count: number; base: number; share: number | null; change: ShareChange };
  levels: { base: number; rows: { level: LevelBucket; count: number; share: number | null }[] };
  /** Jobs that come only from beginners-only downloads: left out of the changes and the two shares. */
  narrow: number;
};

const monthCount = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

/** The periods the key figures compare (I7). */
export function comparedPeriods(filter: Filter, asOf: string | null) {
  const lastComplete = addMonths((asOf ?? new Date().toISOString()).slice(0, 7), -1);
  let now: Span = { from: addMonths(lastComplete, -(CHANGE_MONTHS - 1)), to: lastComplete };
  const selected = Boolean(filter.from || filter.to);
  if (filter.from && filter.to) now = { from: filter.from, to: filter.to };
  else if (filter.from) now = { from: filter.from, to: filter.from > lastComplete ? filter.from : lastComplete };
  else if (filter.to) now = { from: filter.to, to: filter.to };
  const length = monthCount(now.from, now.to);
  return { now, before: { from: addMonths(now.from, -length), to: addMonths(now.from, -1) }, selected };
}

/** The four key figures and their change against the period before. */
export async function highlightsMetric(db: Connection, filter: Filter): Promise<MetricResult<HighlightsData>> {
  const source = await metricSource(db);
  const periods = comparedPeriods(filter, source.asOf);
  const period = (params: Params) => `CASE WHEN ${monthSql('j')} BETWEEN ${params.add(periods.now.from)} AND ${params.add(periods.now.to)} THEN 1
    WHEN ${monthSql('j')} BETWEEN ${params.add(periods.before.from)} AND ${params.add(periods.before.to)} THEN 0 END`;

  const [all] = await rows<{ total: number; employers: number }>(db, filter, [], () =>
    'SELECT count(*)::int AS total, count(DISTINCT company_id) FILTER (WHERE NOT via_agency)::int AS employers FROM j');
  const [created] = await rows<{ n1: number; n0: number; e1: number; e0: number }>(db, filter, ['period'], params => `
    SELECT count(*) FILTER (WHERE p = 1)::int AS n1, count(*) FILTER (WHERE p = 0)::int AS n0,
      count(DISTINCT company_id) FILTER (WHERE p = 1 AND NOT via_agency)::int AS e1, count(DISTINCT company_id) FILTER (WHERE p = 0 AND NOT via_agency)::int AS e0
    FROM (SELECT j.*, ${period(params)} AS p FROM j) j`, true);
  const [narrow] = await rows<{ n: number }>(db, filter, [], () => `SELECT count(*) FILTER (WHERE NOT (${wideSql('j')}))::int AS n FROM j`);

  /** A share of the selection without its own filter (the own-dimension rule), now and in the period before. */
  const shareOf = async (dimension: 'entry', condition: string) => {
    const [whole] = await rows<{ base: number; count: number }>(db, filter, [dimension], () =>
      `SELECT count(*)::int AS base, count(*) FILTER (WHERE ${condition})::int AS count FROM j`, true);
    const [split] = await rows<{ b1: number; b0: number; c1: number; c0: number }>(db, filter, [dimension, 'period'], params => `
      SELECT count(*) FILTER (WHERE p = 1)::int AS b1, count(*) FILTER (WHERE p = 0)::int AS b0,
        count(*) FILTER (WHERE p = 1 AND ${condition})::int AS c1, count(*) FILTER (WHERE p = 0 AND ${condition})::int AS c0
      FROM (SELECT j.*, ${period(params)} AS p FROM j) j`, true);
    return {
      count: whole.count, base: whole.base, share: share(whole.count, whole.base),
      change: { now: share(split.c1, split.b1), before: share(split.c0, split.b0), baseNow: split.b1, baseBefore: split.b0 },
    };
  };

  return {
    data: {
      periods,
      jobs: { total: all.total, created: { now: created.n1, before: created.n0 } },
      employers: { total: all.employers, posting: { now: created.e1, before: created.e0 } },
      entry: await shareOf('entry', 'j.is_entry_level IS TRUE'),
      levels: await levelMix(db, filter),
      narrow: narrow.n,
    },
    base: all.total, source, notes: [],
  };
}

/**
 * The jobs of the selection by level, every level listed. The level filter is left out, so the other levels stay in
 * view; downloads that asked for beginners only are left out, as in the shares of beginners.
 */
async function levelMix(db: Connection, filter: Filter) {
  const found = await rows<{ level: LevelBucket; count: number }>(db, filter, ['level'], () =>
    "SELECT coalesce(j.seniority_group, 'unknown') AS level, count(*)::int AS count FROM j GROUP BY 1", true);
  const counts = new Map(found.map(row => [row.level, row.count]));
  const base = found.reduce((sum, row) => sum + row.count, 0);
  return { base, rows: levelBuckets.map(level => ({ level, count: counts.get(level) ?? 0, share: share(counts.get(level) ?? 0, base) })) };
}

/** A change in percent, or null when the earlier count is too small to compare. */
export const percentChange = (change: Change) => (change.before >= MIN_BASE_SHARE ? (change.now - change.before) / change.before : null);
/** A change of a share in percentage points, or null when either base is below the small-number threshold. */
export const pointChange = (change: ShareChange) =>
  change.now === null || change.before === null || change.baseNow < MIN_BASE_SHARE || change.baseBefore < MIN_BASE_SHARE ? null : change.now - change.before;

// Insight cards --------------------------------------------------------------------------------------------

export type LearnRow = { id: string; label: string; count: number; share: number | null; overall: number | null; ratio: number | null };
export type InsightsData = {
  /** I2: the technologies most often asked in beginner jobs. */
  learn: { base: number; status: 'ok' | 'too-few'; rows: LearnRow[] };
  /** Direct employers with the most beginner jobs. */
  beginnerEmployers: { base: number; rows: { id: string; label: string; count: number }[] };
};

/**
 * "What to learn" and "Who hires beginners". Both look at the beginner jobs of the selection; "What to learn"
 * compares each technology's share there with its share in all jobs of the selection. Technologies the filter
 * already asks for (and the skills above them) are left out, so a click on Python asks what to learn next to it.
 */
export async function insightsMetric(db: Connection, filter: Filter): Promise<MetricResult<InsightsData>> {
  const beginner = 'j.is_entry_level IS TRUE';
  const chosen = filter.skill.length ? (await db.query<{ id: string }>(`WITH RECURSIVE up AS (
      SELECT id, parent_id FROM radar_skills WHERE id = ANY($1::text[])
      UNION SELECT k.id, k.parent_id FROM radar_skills k JOIN up ON k.id = up.parent_id) SELECT id FROM up`, [filter.skill])).rows.map(row => row.id) : [];
  const [bases] = await rows<{ whole: number; beginners: number }>(db, filter, ['entry'], () =>
    `SELECT count(*)::int AS whole, count(*) FILTER (WHERE ${beginner})::int AS beginners FROM j`);
  const raw = await rows<{ id: string; label: string; count: number; overall: number }>(db, filter, ['entry'], params => `
    SELECT k.id, radar_label(k.label_en) AS label, count(DISTINCT h.job_id) FILTER (WHERE ${beginner})::int AS count, count(DISTINCT h.job_id)::int AS overall
    FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id
    WHERE ${technologySql('both')}${chosen.length ? ` AND NOT k.id = ANY(${params.add(chosen)}::text[])` : ''}
    GROUP BY k.id, k.label_en`);
  const learnRows = rankRows(raw, () => false, INSIGHT_ROWS).map(row => {
    const inBeginners = share(row.count, bases.beginners);
    const overall = share(row.overall, bases.whole);
    return { id: row.id, label: technologyLabel(row.id, row.label), count: row.count, share: inBeginners, overall,
      ratio: inBeginners !== null && overall ? inBeginners / overall : null };
  });

  const employers = await rows<{ id: string; label: string; count: number }>(db, filter, ['company'], () => `
    SELECT c.id, c.name AS label, count(*)::int AS count FROM j JOIN radar_employers c ON c.company_id = j.company_id
    WHERE j.is_entry_level IS TRUE AND NOT j.via_agency GROUP BY c.id, c.name`);
  return {
    data: {
      learn: { base: bases.beginners, status: bases.beginners < MIN_BASE_SHARE ? 'too-few' : 'ok', rows: learnRows },
      beginnerEmployers: { base: employers.reduce((sum, row) => sum + row.count, 0), rows: rankRows(employers, () => false, INSIGHT_ROWS) },
    },
    base: bases.whole, source: await metricSource(db), notes: [],
  };
}

// Which technologies? -----------------------------------------------------------------------------------------

export type TechRow = { id: string; label: string; count: number; share: number | null; required: number; ancestors: string[] };
export type TechnologiesData = { view: TechView; rows: TechRow[] };

/** I3. Programming languages (with SQL) or tools; the skill filter is ignored only while the list shows the chosen skills. */
export async function technologiesMetric(db: Connection, filter: Filter): Promise<MetricResult<TechnologiesData>> {
  const view = filter.techView;
  const counted = (ignore: Dimension[]) => rows<{ id: string; label: string; count: number; required: number; parent: string | null; grandparent: string | null }>(db, filter, ignore, () => `
    SELECT k.id, radar_label(k.label_en) AS label, count(DISTINCT h.job_id)::int AS count,
      count(DISTINCT h.job_id) FILTER (WHERE h.requirement = 'required')::int AS required,
      k.parent_id AS parent, (SELECT p.parent_id FROM radar_skills p WHERE p.id = k.parent_id) AS grandparent
    FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id
    WHERE ${technologySql(view)} GROUP BY k.id, k.label_en, k.parent_id`);
  const rank = async (ignore: Dimension[]) => rankRows(await counted(ignore), () => false, view === 'tools' ? 2 * TOP_N : TOP_N);
  let ignore: Dimension[] = ['skill'];
  let ranked = await rank(ignore);
  if (!listsChoice(filter.skill, ranked) || filter.skillMatch === 'all' && filter.skill.length > 1) {
    ignore = [];
    ranked = await rank(ignore);
  }
  const [{ base }] = await rows<{ base: number }>(db, filter, ignore, () => 'SELECT count(*)::int AS base FROM j');
  const list = ranked.map(row => ({
    id: row.id, label: technologyLabel(row.id, row.label), count: row.count, share: share(row.count, base), required: row.required,
    ancestors: [row.parent, row.grandparent].filter((id): id is string => Boolean(id)),
  }));
  return { data: { view, rows: list }, base, source: await metricSource(db), notes: [] };
}

/** Everything the Overview shows: the ten panels of docs/metrics.md and the figures, cards and panel above. */
export async function overviewMetrics(db: Connection, filter: Filter) {
  return {
    ...await allMetrics(db, filter),
    highlights: await highlightsMetric(db, filter),
    insights: await insightsMetric(db, filter),
    technologies: await technologiesMetric(db, filter),
  };
}

export type PostingGaps = { jobs: number; entryUnclear: number; noLanguage: number; viaAgency: number };

/**
 * What postings leave unsaid, for the Quality page (I8): the beginner status, any required language, and the
 * employer behind an agency. These were key figures on the Overview before; they describe the data, not the market.
 */
export async function postingGaps(db: Connection): Promise<PostingGaps> {
  return (await db.query<PostingGaps>(`SELECT count(*)::int AS jobs, count(*) FILTER (WHERE u.is_entry_level IS NULL)::int AS "entryUnclear",
      count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM (${statedLanguagesSql}) s WHERE s.job_id = u.id))::int AS "noLanguage",
      count(*) FILTER (WHERE u.via_agency)::int AS "viaAgency"
    FROM radar_universe u`)).rows[0];
}
