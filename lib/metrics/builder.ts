// The Builder (docs/restructure-plan.md R7): counts jobs by one or two dimensions over the same filter and
// universe as the Overview. A job counts once per group; in dimensions where a job can have several values
// (cantons, skills, languages) it counts in each, so groups can add up to more than the total.

import { csv } from '../csv';
import { monthLabel } from '../format';
import type { Connection } from '../data/db';
import { one, type Query } from '../query';
import { addMonths, metricSource, OTHER_PROFESSIONAL } from './index';
import {
  combinationKeySql, educationBucketSql, educationBuckets, experienceBucketSql, experienceBuckets, hardSkillRowsSql, jobsCte, monthSql,
  Params, reachableSql, statedLanguagesSql, type Filter,
} from './filter';
import { technologyLabel, technologySql } from './insights';
import { educationLabels, experienceLabels } from './explorer';
import { DEMAND_MONTHS } from './constants';

export const dimensions = {
  role: { label: 'Role family', plural: 'role families', multi: false },
  occ: { label: 'Occupation', plural: 'occupations', multi: false },
  canton: { label: 'Canton', plural: 'cantons', multi: true },
  category: { label: 'Skill category', plural: 'skill categories', multi: true },
  skill: { label: 'Skill', plural: 'skills', multi: true },
  tool: { label: 'Tool', plural: 'tools', multi: true },
  plang: { label: 'Programming language', plural: 'programming languages', multi: true },
  soft: { label: 'Soft skill', plural: 'soft skills', multi: true },
  lang: { label: 'Language', plural: 'languages', multi: true },
  langset: { label: 'Language combination', plural: 'language combinations', multi: false },
  company: { label: 'Employer', plural: 'employers', multi: false },
  exp: { label: 'Experience asked', plural: 'experience levels', multi: false },
  edu: { label: 'Education asked', plural: 'education levels', multi: false },
  entry: { label: 'Open to beginners', plural: 'beginner statuses', multi: false },
  reach: { label: 'For our learners', plural: 'learner statuses', multi: false },
  agency: { label: 'Posted by', plural: 'poster types', multi: false },
  month: { label: 'Month created', plural: 'months', multi: false },
} as const;
export type DimensionKey = keyof typeof dimensions;
export const dimensionKeys = Object.keys(dimensions) as DimensionKey[];
export const isDimension = (value: string): value is DimensionKey => value in dimensions;

const fixed = (keys: readonly string[], alias: string) => `array_position(ARRAY[${keys.map(key => `'${key}'`).join(',')}]::text[], ${alias})`;
const skillLevel = (level: 'category' | 'skill' | 'tool') => `SELECT h.job_id, k.id AS key, radar_label(k.label_en) AS label,
  k.id = '${OTHER_PROFESSIONAL}' AS other, NULL::int AS sort FROM (${hardSkillRowsSql}) h JOIN j ON j.id = h.job_id
  JOIN radar_skills k ON k.id = h.skill_id WHERE k.level = '${level}'${level === 'category' ? ' AND k.parent_id IS NULL' : ''}`;

/** Each dimension as rows (job_id, key, label, other, sort) over the filtered jobs `j`. */
const dimensionSql: Record<DimensionKey, string> = {
  role: `SELECT j.id AS job_id, f.id AS key, f.label_en AS label, f.catch_all AS other, NULL::int AS sort
    FROM j JOIN radar_role_family_catalog f ON f.id = j.role_family_id`,
  occ: `SELECT j.id AS job_id, coalesce(j.occupation_id, 'none') AS key, coalesce(o.label_en, 'occupation not mapped') AS label,
    j.occupation_id IS NULL AS other, NULL::int AS sort FROM j LEFT JOIN radar_occupations o ON o.id = j.occupation_id`,
  canton: `SELECT j.id AS job_id, coalesce(l.canton, 'unknown') AS key, coalesce(c.label, 'No location') AS label, l.canton IS NULL AS other,
    NULL::int AS sort FROM j LEFT JOIN radar_job_locations l ON l.job_id = j.id LEFT JOIN radar_cantons c ON c.code = l.canton`,
  category: skillLevel('category'),
  skill: skillLevel('skill'),
  tool: skillLevel('tool'),
  plang: `SELECT h.job_id, k.id AS key, radar_label(k.label_en) AS label, false AS other, NULL::int AS sort FROM (${hardSkillRowsSql}) h
    JOIN j ON j.id = h.job_id JOIN radar_skills k ON k.id = h.skill_id WHERE ${technologySql('languages')}`,
  soft: `SELECT s.job_id, k.id AS key, radar_label(k.label_en) AS label, false AS other, NULL::int AS sort FROM radar_job_skills s
    JOIN j ON j.id = s.job_id JOIN radar_skills k ON k.id = s.skill_id WHERE k.kind = 'soft' AND s.origin <> 'inferred'`,
  lang: `SELECT s.job_id, s.language AS key, l.label_en AS label, false AS other, NULL::int AS sort FROM (${statedLanguagesSql}) s
    JOIN j ON j.id = s.job_id JOIN radar_languages l ON l.code = s.language`,
  langset: `SELECT j.id AS job_id, k.key, k.key AS label, k.key = 'none' AS other, NULL::int AS sort
    FROM j CROSS JOIN LATERAL (SELECT ${combinationKeySql('j')} AS key) k`,
  company: `SELECT j.id AS job_id, c.id AS key, c.name AS label, false AS other, NULL::int AS sort FROM j JOIN radar_employers c ON c.company_id = j.company_id`,
  exp: `SELECT j.id AS job_id, b.key, b.key AS label, b.key = 'unknown' AS other, ${fixed(experienceBuckets, 'b.key')} AS sort
    FROM j CROSS JOIN LATERAL (SELECT (${experienceBucketSql('j')}) AS key) b`,
  edu: `SELECT j.id AS job_id, b.key, b.key AS label, b.key = 'unknown' AS other, ${fixed(educationBuckets, 'b.key')} AS sort
    FROM j CROSS JOIN LATERAL (SELECT ${educationBucketSql('j')} AS key) b`,
  entry: `SELECT j.id AS job_id, b.key, b.key AS label, b.key = 'unknown' AS other, ${fixed(['yes', 'no', 'unknown'], 'b.key')} AS sort
    FROM j CROSS JOIN LATERAL (SELECT CASE WHEN j.is_entry_level THEN 'yes' WHEN NOT j.is_entry_level THEN 'no' ELSE 'unknown' END AS key) b`,
  reach: `SELECT j.id AS job_id, CASE WHEN ${reachableSql('j')} THEN 'yes' ELSE 'no' END AS key, '' AS label, false AS other,
    CASE WHEN ${reachableSql('j')} THEN 1 ELSE 2 END AS sort FROM j`,
  agency: `SELECT j.id AS job_id, CASE WHEN j.via_agency THEN 'agency' ELSE 'direct' END AS key, '' AS label, false AS other,
    CASE WHEN j.via_agency THEN 2 ELSE 1 END AS sort FROM j`,
  month: `SELECT j.id AS job_id, ${monthSql('j')} AS key, ${monthSql('j')} AS label, false AS other, NULL::int AS sort FROM j`,
};

const fixedLabels: Partial<Record<DimensionKey, Record<string, string>>> = {
  exp: experienceLabels, edu: educationLabels,
  entry: { yes: 'Open to beginners', no: 'Not for beginners', unknown: 'Not stated' },
  reach: { yes: 'For our learners', no: 'Not for our learners' },
  agency: { direct: 'Direct employer', agency: 'Recruitment agency' },
};

export type Group = { key: string; label: string; other: boolean; sort: number | null; jobs: number };
export type Cell = { x: string; y: string; count: number };
export type BuilderTable = {
  x: DimensionKey; by: DimensionKey | null;
  /** Jobs in the selection: the base of "share of jobs". */
  total: number;
  /** Every value of x with its jobs, in display order; with a split, `jobs` is the base of "share of row". */
  rows: Group[];
  /** Every value of the split, in display order, with the jobs among the rows. */
  columns: Group[];
  cells: Cell[];
};

/** A table by beginner status is a share of beginners, so it leaves out beginners-only downloads (filter.ts). */
const beginnerShares = (x: DimensionKey | null, by: DimensionKey | null) => [x, by].some(dimension => dimension === 'entry' || dimension === 'reach');

async function labelsFor(db: Connection, dimension: DimensionKey, groups: Group[]) {
  if (fixedLabels[dimension]) for (const group of groups) group.label = fixedLabels[dimension]![group.key] ?? group.key;
  if (dimension === 'month') for (const group of groups) group.label = monthLabel(group.key);
  if (dimension === 'plang') for (const group of groups) group.label = technologyLabel(group.key, group.label);
  if (dimension === 'langset') {
    const names = new Map((await db.query<{ code: string; label: string }>('SELECT code, label_en AS label FROM radar_languages')).rows.map(row => [row.code, row.label]));
    for (const group of groups) group.label = group.key === 'none' ? 'No required language stated' : group.key.split('+').map(code => names.get(code) ?? code).join(' + ');
  }
}

/** Display order: fixed scales and months in their order, everything else by jobs; catch-all groups last. */
function order(dimension: DimensionKey, groups: Group[]) {
  return groups.sort((a, b) => dimension === 'month' ? a.key.localeCompare(b.key)
    : Number(a.other) - Number(b.other) || (a.sort ?? 0) - (b.sort ?? 0) || b.jobs - a.jobs || a.label.localeCompare(b.label));
}

/** Counts by x, or by x and a split; the whole filter applies (no own-dimension rule, unlike the Overview panels). */
export async function builderTable(db: Connection, filter: Filter, x: DimensionKey, by: DimensionKey | null): Promise<BuilderTable> {
  const params = new Params();
  const head = `WITH ${jobsCte(filter, params, [], beginnerShares(x, by))}, a AS (${dimensionSql[x]})${by ? `, b AS (${dimensionSql[by]})` : ''}`;
  const run = <T extends object>(body: string) => db.query<T>(`${head} ${body}`, params.values).then(result => result.rows);
  const total = (await run<{ n: number }>('SELECT count(*)::int AS n FROM j'))[0].n;
  const rows = await run<Group>('SELECT key, min(label) AS label, bool_or(other) AS other, min(sort) AS sort, count(DISTINCT job_id)::int AS jobs FROM a GROUP BY key');
  let columns: Group[] = [];
  let cells: Cell[] = [];
  if (by) {
    // A column counts all its jobs, also those with no value of x, as a row does for the split:
    // "share of column" then reads "of all beginner jobs", the same base as the Overview cards.
    columns = await run<Group>(`SELECT key, min(label) AS label, bool_or(other) AS other, min(sort) AS sort, count(DISTINCT job_id)::int AS jobs
      FROM b GROUP BY key`);
    cells = await run<Cell>('SELECT a.key AS x, b.key AS y, count(DISTINCT a.job_id)::int AS count FROM a JOIN b ON b.job_id = a.job_id GROUP BY a.key, b.key');
    await labelsFor(db, by, columns);
  }
  await labelsFor(db, x, rows);
  return { x, by, total, rows: order(x, rows), columns: order(by ?? x, columns), cells };
}

/**
 * Each job's groups in one dimension, labelled and ordered as builderTable gives them (AI Radar's grains count
 * the same rows as the figure they show).
 */
export async function dimensionMembers(db: Connection, filter: Filter, x: DimensionKey) {
  const params = new Params();
  const members = (await db.query<{ job_id: string; key: string; label: string; other: boolean; sort: number | null }>(
    `WITH ${jobsCte(filter, params, [], beginnerShares(x, null))}, a AS (${dimensionSql[x]}) SELECT DISTINCT job_id, key, label, other, sort FROM a`, params.values)).rows;
  const groups = new Map<string, Group & { ids: Set<string> }>();
  for (const row of members) {
    const group = groups.get(row.key) ?? { key: row.key, label: row.label, other: row.other, sort: row.sort, jobs: 0, ids: new Set<string>() };
    group.ids.add(row.job_id);
    group.jobs = group.ids.size;
    groups.set(row.key, group);
  }
  const list = [...groups.values()];
  await labelsFor(db, x, list);
  const plain = list.map(group => ({ key: group.key, label: group.label, other: group.other, sort: group.sort, jobs: group.jobs }));
  return { groups: order(x, plain), members: members.map(row => ({ job: row.job_id, key: row.key })) };
}

export type TrendSeries = { key: string; label: string; counts: number[] };
export type BuilderTrend = { months: string[]; totals: number[]; series: TrendSeries[]; dimension: DimensionKey | null; more: number };
export const TREND_SERIES = 4;

/** The months a trend shows: the complete months before the as-of month, the last DEMAND_MONTHS or the selected period. */
export async function trendMonthList(db: Connection, filter: Filter) {
  const source = await metricSource(db);
  const asOfMonth = (source.asOf ?? new Date().toISOString()).slice(0, 7);
  const last = filter.to && filter.to < asOfMonth ? filter.to : addMonths(asOfMonth, -1);
  const first = filter.from && filter.from <= last ? filter.from : addMonths(last, -(DEMAND_MONTHS - 1));
  const months: string[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) months.push(month);
  return months;
}

/**
 * Jobs per created month for the largest values of one dimension (or all jobs when none), over the complete
 * months before the as-of month: the last DEMAND_MONTHS by default, or the selected period.
 */
export async function builderTrend(db: Connection, filter: Filter, dimension: DimensionKey | null): Promise<BuilderTrend> {
  const months = await trendMonthList(db, filter);
  const [first, last] = [months[0], months[months.length - 1]];
  const params = new Params();
  const head = `WITH ${jobsCte(filter, params, [], beginnerShares(dimension, null))}, m AS (SELECT j.id AS job_id, ${monthSql('j')} AS month FROM j)`;
  const totalsRows = (await db.query<{ month: string; n: number }>(`${head} SELECT month, count(*)::int AS n FROM m GROUP BY month`, params.values)).rows;
  const totals = months.map(month => totalsRows.find(row => row.month === month)?.n ?? 0);
  if (!dimension || dimension === 'month') return { months, totals, series: [{ key: 'all', label: 'All jobs', counts: totals }], dimension: null, more: 0 };

  const groups = (await db.query<Group & { month: string }>(`${head}, a AS (${dimensionSql[dimension]})
    SELECT a.key, min(a.label) AS label, bool_or(a.other) AS other, min(a.sort) AS sort, m.month, count(DISTINCT a.job_id)::int AS jobs
    FROM a JOIN m ON m.job_id = a.job_id WHERE m.month BETWEEN ${params.add(first)} AND ${params.add(last)} GROUP BY a.key, m.month`, params.values)).rows;
  const byKey = new Map<string, Group & { counts: number[] }>();
  for (const row of groups) {
    const entry = byKey.get(row.key) ?? { ...row, jobs: 0, counts: months.map(() => 0) };
    entry.jobs += row.jobs;
    entry.counts[months.indexOf(row.month)] = row.jobs;
    byKey.set(row.key, entry);
  }
  const ranked = [...byKey.values()].filter(group => !group.other).sort((a, b) => b.jobs - a.jobs || a.label.localeCompare(b.label));
  const top = ranked.slice(0, TREND_SERIES);
  await labelsFor(db, dimension, top);
  return { months, totals, series: top.map(group => ({ key: group.key, label: group.label, counts: group.counts })), dimension, more: ranked.length - top.length };
}

/**
 * The filter that selects one group, for "open these jobs": the group's value narrows the filter on that
 * dimension. Groups the filter cannot express exactly return null: not for beginners, beginner status unknown,
 * agency jobs, unmapped occupations, and a value outside a list the filter already restricts in a dimension
 * where a job can have several values (a Bern column under a Zürich filter holds jobs listed in both).
 */
export function groupFilter(filter: Filter, dimension: DimensionKey, key: string, other?: { dimension: DimensionKey; key: string }): Filter | null {
  const next: Filter = { ...filter, dropped: [] };
  const narrow = (current: string[], value: string) => (current.length === 0 || current.includes(value) ? [value] : null);
  const apply = (dim: DimensionKey, value: string): boolean => {
    switch (dim) {
      case 'role': next.role = [value]; return true;
      case 'occ': if (value === 'none') return false; next.occ = [value]; return true;
      case 'company': next.company = [value]; return true;
      case 'langset': next.langset = [value]; return true;
      case 'exp': next.exp = [value as Filter['exp'][number]]; return true;
      case 'edu': next.edu = [value as Filter['edu'][number]]; return true;
      case 'month': next.from = value; next.to = value; return true;
      case 'entry': if (value !== 'yes') return false; next.entry = true; return true;
      case 'reach': if (value !== 'yes') return false; next.reach = true; return true;
      case 'agency': if (value !== 'direct') return false; next.excludeAgencies = true; return true;
      case 'canton': case 'soft': case 'lang': {
        const list = narrow(next[dim], value);
        if (!list) return false;
        next[dim] = list;
        return true;
      }
      case 'category': case 'skill': case 'tool': case 'plang': {
        // Skills combine with "all of them", which the filter can express only when it has one skill or already uses "all".
        if (next.skill.includes(value)) return true;
        if (next.skill.length > 1 && next.skillMatch !== 'all') return false;
        next.skill = [...next.skill, value];
        if (next.skill.length > 1) next.skillMatch = 'all';
        return true;
      }
    }
  };
  if (!apply(dimension, key)) return null;
  if (other && !apply(other.dimension, other.key)) return null;
  return next;
}

// The question in the URL ------------------------------------------------------------------------------

export const views = ['bars', 'stacked', 'heat', 'profile', 'map', 'trend', 'table'] as const;
export type BuilderView = typeof views[number];
export const tops = [10, 25, 50] as const;
export type BuilderTop = typeof tops[number];
/**
 * The question: what to compare, the optional split, the view, what a number counts (jobs, share of the row or
 * of the column), how many groups to show (`top`, null for the view's own default) and their order.
 */
export type BuilderState = {
  x: DimensionKey; by: DimensionKey | null; view: BuilderView; count: 'jobs' | 'share' | 'column'; top: BuilderTop | null; sort: 'jobs' | 'name';
};
export const BUILDER_PATH = '/builder';
/** Dimensions with an order of their own (months, scales), which "A–Z" does not change. */
export const ordered = (dimension: DimensionKey) => ['month', 'exp', 'edu', 'entry', 'reach', 'agency'].includes(dimension);

/** Reads the question; unknown values fall back to role family, no split, bars (heat map with a split), jobs, the view's own number of groups, largest first. */
export function readBuilderState(query: Query): BuilderState {
  const rawX = one(query, 'x');
  const x: DimensionKey = isDimension(rawX) ? rawX : 'role';
  const rawBy = one(query, 'by');
  const by = isDimension(rawBy) && rawBy !== x ? rawBy : null;
  const rawView = one(query, 'view');
  const view = (views as readonly string[]).includes(rawView) ? rawView as BuilderView : by ? 'heat' : 'bars';
  const rawCount = one(query, 'count');
  const top = Number(one(query, 'top'));
  return {
    x, by, view, count: rawCount === 'share' || rawCount === 'column' ? rawCount : 'jobs',
    top: (tops as readonly number[]).includes(top) ? top as BuilderTop : null, sort: one(query, 'sort') === 'name' ? 'name' : 'jobs',
  };
}

export const builderQuery = (state: BuilderState): Query => ({
  x: state.x, by: state.by ?? undefined, view: state.view, count: state.count === 'jobs' ? undefined : state.count,
  top: state.top ? String(state.top) : undefined, sort: state.sort === 'name' ? 'name' : undefined,
});

/** How many groups a view shows by default: a ranked list more, a chart with two dimensions fewer. */
export const defaultTop = (view: BuilderView): BuilderTop => (view === 'bars' || view === 'table' ? 25 : 10);

/**
 * The groups a chart shows: the `top` largest (catch-all groups last, when there is room), then in the chosen
 * order. Months and scales keep their own order.
 */
export function pickGroups(dimension: DimensionKey, groups: Group[], top: number, sort: BuilderState['sort'], withOther = true) {
  const ranked = [...groups].filter(group => withOther || !group.other).sort((a, b) => Number(a.other) - Number(b.other) || b.jobs - a.jobs || a.label.localeCompare(b.label));
  const picked = ranked.slice(0, top);
  if (ordered(dimension)) return groups.filter(group => picked.includes(group));
  return sort === 'name' ? picked.sort((a, b) => Number(a.other) - Number(b.other) || a.label.localeCompare(b.label)) : picked;
}

// CSV -----------------------------------------------------------------------------------------------------

const ratio = (count: number, base: number) => (base > 0 ? Math.round(count / base * 1000) / 1000 : null);

/** Every group of the current question, largest first (by month for a trend), with the shares the page shows. */
export async function builderCsv(db: Connection, filter: Filter, state: BuilderState) {
  if (state.view === 'trend') {
    const trend = await builderTrend(db, filter, state.x === 'month' ? state.by : state.x);
    const name = trend.dimension ? dimensions[trend.dimension].label : 'Series';
    return csv([['Month', name, 'Jobs', 'Share of the month\'s jobs'],
      ...trend.months.flatMap((month, index) => trend.series.map(series => [month, series.label, series.counts[index], ratio(series.counts[index], trend.totals[index])]))]);
  }
  const table = await builderTable(db, filter, state.x, state.by);
  const xLabel = dimensions[state.x].label;
  if (!state.by) return csv([[xLabel, 'Jobs', 'Share of jobs'], ...table.rows.map(row => [row.label, row.jobs, ratio(row.jobs, table.total)])]);
  const rows = new Map(table.rows.map(row => [row.key, row]));
  const columns = new Map(table.columns.map(column => [column.key, column]));
  return csv([[xLabel, dimensions[state.by].label, 'Jobs', 'Share of row', 'Share of column'],
    ...[...table.cells].sort((a, b) => b.count - a.count).map(item => {
      const row = rows.get(item.x)!;
      const column = columns.get(item.y);
      return [row.label, column?.label ?? item.y, item.count, ratio(item.count, row.jobs), column ? ratio(item.count, column.jobs) : null];
    })]);
}
