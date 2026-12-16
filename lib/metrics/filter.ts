// The shared dashboard filter (docs/metrics.md §1.2–1.3): parsed from URL parameters, checked against the
// reference data, and turned into SQL over the universe. Values within one parameter are combined with OR,
// different parameters with AND.

import type { Connection } from '../data/db';
import { seniorityGroups } from '../domain/vocabulary';
import { many, one, type Query } from '../query';
import { TREND_MONTHS } from './constants';

export const experienceBuckets = ['0-1', '2-3', '4+', 'unknown'] as const;
export type ExperienceBucket = typeof experienceBuckets[number];
export const educationBuckets = ['none', 'vocational', 'tertiary', 'unknown'] as const;
export type EducationBucket = typeof educationBuckets[number];
/** The level of a posting in groups (db/006_levels.sql); unknown = not stated. */
export const levelBuckets = [...seniorityGroups, 'unknown'] as const;
export type LevelBucket = typeof levelBuckets[number];

export type Filter = {
  /** Created months, YYYY-MM, inclusive; either end may be absent. */
  from: string | null;
  to: string | null;
  canton: string[];
  role: string[];
  occ: string[];
  skill: string[];
  skillMatch: 'any' | 'all';
  soft: string[];
  lang: string[];
  langset: string[];
  company: string[];
  exp: ExperienceBucket[];
  edu: EducationBucket[];
  level: LevelBucket[];
  /** Where the posting came from: x28, techmap, headcountlabs, … */
  source: string[];
  entry: boolean;
  /** "For our learners" (docs/insights-plan.md I5): open to beginners and no German above B1. */
  reach: boolean;
  excludeAgencies: boolean;
  excludeStale: boolean;
  /** Panel settings, not filters: M7 lists agency employers too; M9 compares periods of 3 or 6 months. */
  employersWithAgencies: boolean;
  trendMonths: typeof TREND_MONTHS[number];
  /** The skills panel shows hard skills (M4) or soft skills (M5); both are computed. */
  skillView: 'hard' | 'soft';
  /** The beginners panel (M10) shows experience or education; the languages panel (M6) combinations or German levels. */
  barrierView: 'experience' | 'education';
  languageView: 'combinations' | 'german';
  /** The technologies panel shows programming languages or tools (docs/insights-plan.md I3). */
  techView: 'languages' | 'tools';
  /** Parameter values that were dropped because they are unknown or malformed. */
  dropped: string[];
};

/** A filter dimension a panel can ignore under the own-dimension rule (§1.3). */
export type Dimension = 'period' | 'canton' | 'role' | 'occ' | 'skill' | 'soft' | 'lang' | 'langset' | 'company' | 'exp' | 'edu' | 'level' | 'source' | 'entry' | 'reach';

export const emptyFilter = (): Filter => ({
  from: null, to: null, canton: [], role: [], occ: [], skill: [], skillMatch: 'any', soft: [], lang: [], langset: [],
  company: [], exp: [], edu: [], level: [], source: [], entry: false, reach: false, excludeAgencies: false, excludeStale: false,
  employersWithAgencies: false, trendMonths: 3, skillView: 'hard', barrierView: 'experience', languageView: 'combinations', techView: 'languages', dropped: [],
});

const month = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The fixed order of languages in a combination key (M6): de, fr, it, en, then the others alphabetically. */
const languageOrder = ['de', 'fr', 'it', 'en'];
export function combinationKey(codes: string[]) {
  const rank = (code: string) => (languageOrder.includes(code) ? languageOrder.indexOf(code) : languageOrder.length);
  const sorted = [...new Set(codes)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return sorted.length ? sorted.join('+') : 'none';
}

/**
 * Reads the filter from URL parameters. Unknown ids and malformed values are dropped and listed in `dropped`.
 * A "+" typed into a URL arrives as a space, so "4 " reads as "4+" and "de en" as "de+en".
 */
export async function readFilter(db: Connection, query: Query): Promise<Filter> {
  const filter = emptyFilter();
  const drop = (parameter: string, value: string) => filter.dropped.push(`${parameter}=${value}`);
  const ids = async (sql: string) => new Set((await db.query<{ id: string }>(sql)).rows.map(row => row.id));
  const pick = <T extends string>(parameter: string, allowed: Set<string> | readonly string[], normalize = (value: string) => value) => {
    const known = allowed instanceof Set ? allowed : new Set(allowed);
    const values: T[] = [];
    for (const raw of many(query, parameter)) {
      // An empty value comes from a select's placeholder; it means nothing, so it is not reported as dropped.
      if (!raw.trim()) continue;
      const value = normalize(raw.trim());
      if (known.has(value)) {
        if (!values.includes(value as T)) values.push(value as T);
      } else drop(parameter, raw);
    }
    return values;
  };

  for (const end of ['from', 'to'] as const) {
    const value = one(query, end).trim();
    if (!value) continue;
    if (month.test(value)) filter[end] = value;
    else drop(end, value);
  }
  if (filter.from && filter.to && filter.from > filter.to) [filter.from, filter.to] = [filter.to, filter.from];

  filter.canton = pick('canton', new Set([...await ids('SELECT code AS id FROM radar_cantons'), 'unknown']), value => (value === 'unknown' ? value : value.toUpperCase()));
  filter.role = pick('role', await ids('SELECT id FROM radar_role_family_catalog WHERE is_it'));
  filter.occ = many(query, 'occ').length ? pick('occ', await ids('SELECT id FROM radar_occupations')) : [];
  filter.skill = many(query, 'skill').length ? pick('skill', await ids("SELECT id FROM radar_skills WHERE kind = 'hard'")) : [];
  filter.skillMatch = one(query, 'skill_match') === 'all' ? 'all' : 'any';
  filter.soft = pick('soft', await ids("SELECT id FROM radar_skills WHERE kind = 'soft'"));
  const languages = await ids('SELECT code AS id FROM radar_languages');
  filter.lang = pick('lang', languages, value => value.toLowerCase());
  for (const raw of many(query, 'langset')) {
    const codes = raw.trim().toLowerCase().split(/[+ ]+/).filter(Boolean);
    const none = codes.length === 1 && codes[0] === 'none';
    if (!codes.length || !none && !codes.every(code => languages.has(code))) {
      drop('langset', raw);
      continue;
    }
    const key = none ? 'none' : combinationKey(codes);
    if (!filter.langset.includes(key)) filter.langset.push(key);
  }
  filter.company = many(query, 'company').length ? pick('company', await ids('SELECT id FROM radar_companies')) : [];
  filter.exp = pick<ExperienceBucket>('exp', experienceBuckets, value => (value === '4' ? '4+' : value));
  filter.edu = pick<EducationBucket>('edu', educationBuckets);
  filter.level = pick<LevelBucket>('level', levelBuckets);
  filter.source = many(query, 'source').length ? pick('source', await ids('SELECT DISTINCT source AS id FROM radar_jobs')) : [];
  filter.entry = one(query, 'entry') === '1';
  filter.reach = one(query, 'reach') === '1';
  filter.excludeAgencies = one(query, 'agencies') === 'exclude';
  filter.excludeStale = one(query, 'stale') === 'exclude';
  filter.employersWithAgencies = one(query, 'employers') === 'all';
  filter.trendMonths = TREND_MONTHS.find(months => String(months) === one(query, 'trend')) ?? 3;
  filter.skillView = one(query, 'skills') === 'soft' ? 'soft' : 'hard';
  filter.barrierView = one(query, 'barrier') === 'education' ? 'education' : 'experience';
  filter.languageView = one(query, 'languages') === 'german' ? 'german' : 'combinations';
  filter.techView = one(query, 'tech') === 'tools' ? 'tools' : 'languages';
  return filter;
}

/** The URL parameters of a filter, for links: the inverse of readFilter. */
export function filterQuery(filter: Filter): Query {
  const query: Query = {};
  if (filter.from) query.from = filter.from;
  if (filter.to) query.to = filter.to;
  for (const key of ['canton', 'role', 'occ', 'skill', 'soft', 'lang', 'langset', 'company', 'exp', 'edu', 'level', 'source'] as const) {
    if (filter[key].length) query[key] = [...filter[key]];
  }
  if (filter.skillMatch === 'all') query.skill_match = 'all';
  if (filter.entry) query.entry = '1';
  if (filter.reach) query.reach = '1';
  if (filter.excludeAgencies) query.agencies = 'exclude';
  if (filter.excludeStale) query.stale = 'exclude';
  if (filter.employersWithAgencies) query.employers = 'all';
  if (filter.trendMonths !== 3) query.trend = String(filter.trendMonths);
  if (filter.skillView === 'soft') query.skills = 'soft';
  if (filter.barrierView === 'education') query.barrier = 'education';
  if (filter.languageView === 'german') query.languages = 'german';
  if (filter.techView === 'tools') query.tech = 'tools';
  return query;
}

/** Collects positional parameters while SQL is assembled. */
export class Params {
  values: unknown[] = [];
  add(value: unknown) {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/** The created month of a job, Europe/Zurich. */
export const monthSql = (alias = 'u') => `to_char(${alias}.created_at AT TIME ZONE 'Europe/Zurich', 'YYYY-MM')`;
export const experienceBucketSql = (alias = 'u') => `CASE WHEN ${alias}.experience_min_years IS NULL THEN 'unknown'
  WHEN ${alias}.experience_min_years <= 1 THEN '0-1' WHEN ${alias}.experience_min_years <= 3 THEN '2-3' ELSE '4+' END`;
export const educationBucketSql = (alias = 'u') =>
  `coalesce((SELECT e.bucket FROM radar_education_levels e WHERE e.id = ${alias}.education_level_id), 'unknown')`;
/** Stated languages (M6): resolved languages whose requirement is not only "preferred". */
export const statedLanguagesSql = "SELECT r.job_id, r.language, r.min_level FROM radar_job_languages_resolved r WHERE r.requirement <> 'preferred'";
export const languageRankSql = (column: string) =>
  `CASE ${column} WHEN 'de' THEN 0 WHEN 'fr' THEN 1 WHEN 'it' THEN 2 WHEN 'en' THEN 3 ELSE 4 END, ${column}`;
export const combinationKeySql = (alias = 'u') => `coalesce((SELECT string_agg(s.language, '+' ORDER BY ${languageRankSql('s.language')})
  FROM (${statedLanguagesSql}) s WHERE s.job_id = ${alias}.id), 'none')`;
/**
 * Hard-skill rows that count for has(j, s) (M4): explicit rows at any level, inferred rows only above the tool
 * level, because inference goes upwards only.
 */
export const hardSkillRowsSql = `SELECT s.job_id, s.skill_id, s.requirement FROM radar_job_skills s JOIN radar_skills k ON k.id = s.skill_id
  WHERE k.kind = 'hard' AND (s.origin <> 'inferred' OR k.level IS DISTINCT FROM 'tool')`;

/** German levels a learner can reach during the programme (docs/insights-plan.md I5). */
export const REACHABLE_GERMAN = ['A1', 'A2', 'B1'] as const;
/**
 * "Reachable for our learners": open to beginners, and German is not stated as a requirement above B1. German
 * stated without a level does not count as reachable, because the level cannot be told.
 */
export const reachableSql = (alias = 'u') => `(${alias}.is_entry_level IS TRUE AND NOT EXISTS (SELECT 1 FROM (${statedLanguagesSql}) g
  WHERE g.job_id = ${alias}.id AND g.language = 'de' AND (g.min_level IS NULL OR g.min_level NOT IN (${REACHABLE_GERMAN.map(level => `'${level}'`).join(', ')}))))`;

/** The WHERE conditions of a filter over radar_universe (alias `u`), leaving out the ignored dimensions. */
export function filterConditions(filter: Filter, params: Params, ignore: Dimension[] = [], alias = 'u') {
  const skip = new Set(ignore);
  const conditions: string[] = [];
  const list = (values: string[]) => `${params.add(values)}::text[]`;
  if (!skip.has('period')) {
    if (filter.from) conditions.push(`${monthSql(alias)} >= ${params.add(filter.from)}`);
    if (filter.to) conditions.push(`${monthSql(alias)} <= ${params.add(filter.to)}`);
  }
  if (!skip.has('canton') && filter.canton.length) {
    const named = filter.canton.filter(code => code !== 'unknown');
    const parts = [];
    if (named.length) parts.push(`EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = ${alias}.id AND l.canton = ANY(${list(named)}))`);
    if (filter.canton.includes('unknown')) parts.push(`NOT EXISTS (SELECT 1 FROM radar_job_locations l WHERE l.job_id = ${alias}.id)`);
    conditions.push(`(${parts.join(' OR ')})`);
  }
  if (!skip.has('role') && filter.role.length) conditions.push(`${alias}.role_family_id = ANY(${list(filter.role)})`);
  if (!skip.has('occ') && filter.occ.length) conditions.push(`${alias}.occupation_id = ANY(${list(filter.occ)})`);
  if (!skip.has('skill') && filter.skill.length) {
    const has = (ids: string[]) => `EXISTS (SELECT 1 FROM (${hardSkillRowsSql}) h WHERE h.job_id = ${alias}.id AND h.skill_id = ANY(${list(ids)}))`;
    conditions.push(filter.skillMatch === 'all' ? filter.skill.map(id => has([id])).join(' AND ') : has(filter.skill));
  }
  if (!skip.has('soft') && filter.soft.length) {
    conditions.push(`EXISTS (SELECT 1 FROM radar_job_skills s WHERE s.job_id = ${alias}.id AND s.origin <> 'inferred' AND s.skill_id = ANY(${list(filter.soft)}))`);
  }
  if (!skip.has('lang') && filter.lang.length) {
    conditions.push(`EXISTS (SELECT 1 FROM (${statedLanguagesSql}) s WHERE s.job_id = ${alias}.id AND s.language = ANY(${list(filter.lang)}))`);
  }
  if (!skip.has('langset') && filter.langset.length) conditions.push(`${combinationKeySql(alias)} = ANY(${list(filter.langset)})`);
  if (!skip.has('company') && filter.company.length) conditions.push(`${alias}.company_id IN (SELECT e.company_id FROM radar_employers e WHERE e.id IN
    (SELECT id FROM radar_employers WHERE company_id = ANY(${list(filter.company)})))`);
  if (!skip.has('exp') && filter.exp.length) conditions.push(`(${experienceBucketSql(alias)}) = ANY(${list(filter.exp)})`);
  if (!skip.has('edu') && filter.edu.length) conditions.push(`${educationBucketSql(alias)} = ANY(${list(filter.edu)})`);
  if (!skip.has('level') && filter.level.length) conditions.push(`coalesce(${alias}.seniority_group, 'unknown') = ANY(${list(filter.level)})`);
  if (!skip.has('source') && filter.source.length) conditions.push(`${alias}.source = ANY(${list(filter.source)})`);
  if (!skip.has('entry') && filter.entry) conditions.push(`${alias}.is_entry_level IS TRUE`);
  if (!skip.has('reach') && filter.reach) conditions.push(reachableSql(alias));
  if (filter.excludeAgencies) conditions.push(`NOT ${alias}.via_agency`);
  if (filter.excludeStale) conditions.push(`NOT ('stale' = ANY(${alias}.quality_flags))`);
  return conditions;
}

/** `WITH j AS (...)`: the jobs of the universe that match the filter, minus the ignored dimensions. */
/**
 * A job that does not come only from downloads that asked for beginners (docs/guided-data-plan.md §9). A share of
 * beginner jobs and a comparison of periods count these jobs only: the others describe what was downloaded.
 */
export const wideSql = (alias = 'u') => `NOT EXISTS (SELECT 1 FROM radar_jobs b WHERE b.id = ${alias}.id AND b.beginners_only)`;

/** `wide`: only the jobs that shares of beginners and comparisons of periods may count. */
export function jobsCte(filter: Filter, params: Params, ignore: Dimension[] = [], wide = false) {
  const conditions = filterConditions(filter, params, ignore);
  if (wide) conditions.push(wideSql('u'));
  return `j AS (SELECT u.* FROM radar_universe u${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''})`;
}
