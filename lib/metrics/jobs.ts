// The jobs behind the numbers (docs/restructure-plan.md R7): the list of postings that match a filter, its CSV,
// and one posting with the origin of each value. The list and the CSV use the same filter and universe as the
// Overview and the Builder, so a count there and the length of the list here agree.
//
// Privacy (docs/data-model.md §1): the posting text, with personal data removed, is shown on the posting page
// with the quotes behind each value marked (docs/insights-plan.md I9). Real data only reaches signed-in staff
// (lib/data/dataset.ts), so guests only ever see the invented demo texts. The text never goes into a CSV.

import { csv } from '../csv';
import type { Connection } from '../data/db';
import type { SeniorityGroup } from '../domain/vocabulary';
import { sourceName } from '../pipeline/sources';
import { one, type Query } from '../query';
import { jobsCte, Params, statedLanguagesSql, type Filter } from './filter';

export const JOBS_PATH = '/jobs';
export const PAGE_SIZE = 25;
/** The page of one posting; ids hold a colon ("x28:…", "demo:0001"), so they are encoded. */
export const jobPath = (id: string) => `${JOBS_PATH}/${encodeURIComponent(id)}`;

const createdSql = "to_char(j.created_at AT TIME ZONE 'Europe/Zurich', 'YYYY-MM-DD')";
const cantonsSql = (column: 'l.canton' | 'ca.label') => `ARRAY(SELECT ${column} FROM radar_job_locations l JOIN radar_cantons ca ON ca.code = l.canton
  WHERE l.job_id = j.id ORDER BY l.is_primary DESC, ${column})`;
const languageOrderSql = "CASE r.language WHEN 'de' THEN 0 WHEN 'fr' THEN 1 WHEN 'it' THEN 2 WHEN 'en' THEN 3 ELSE 4 END, r.language";
/** Explicit hard skills below the category level, required ones first. */
const skillsSql = `ARRAY(SELECT radar_label(k.label_en) FROM radar_job_skills s JOIN radar_skills k ON k.id = s.skill_id
  WHERE s.job_id = j.id AND k.kind = 'hard' AND s.origin <> 'inferred' AND k.level IS DISTINCT FROM 'category'
  GROUP BY k.label_en ORDER BY min(CASE s.requirement WHEN 'required' THEN 0 WHEN 'unknown' THEN 1 ELSE 2 END), k.label_en)`;

// The list ----------------------------------------------------------------------------------------------

export const sorts = ['newest', 'oldest'] as const;
export type JobSort = typeof sorts[number];
/** The list's own URL parameters, next to the filter: page, order and the posting shown beside the list. */
export type JobsState = { page: number; sort: JobSort; job: string | null };

export function readJobsState(query: Query): JobsState {
  const page = Number(one(query, 'page'));
  const sort = one(query, 'sort');
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    sort: (sorts as readonly string[]).includes(sort) ? sort as JobSort : 'newest',
    job: one(query, 'job') || null,
  };
}

export const jobsQuery = (state: Partial<JobsState>): Query => ({
  page: state.page && state.page > 1 ? String(state.page) : undefined,
  sort: state.sort && state.sort !== 'newest' ? state.sort : undefined,
  job: state.job ?? undefined,
});

export type JobRow = {
  id: string; title: string; company: string; agency: boolean; cantons: string[]; roleFamily: string; created: string;
  entry: boolean | null; remote: string | null; stale: boolean;
  /** Stated languages with their level, for example "German B2". */
  languages: string[];
  /** junior, middle or senior; null when not stated. */
  level: SeniorityGroup | null;
  /** True when the source gave no publication date: `created` is the day it was first seen. */
  firstSeenDate: boolean;
};
export type JobList = { total: number; page: number; pages: number; first: number; rows: JobRow[] };

/** One page of the matching jobs. A page past the end shows the last page. */
export async function jobList(db: Connection, filter: Filter, { page = 1, sort = 'newest' }: Partial<JobsState> = {}): Promise<JobList> {
  const params = new Params();
  const cte = jobsCte(filter, params);
  const total = (await db.query<{ n: number }>(`WITH ${cte} SELECT count(*)::int AS n FROM j`, params.values)).rows[0].n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const rows = (await db.query<{
    id: string; title: string; company: string; agency: boolean; cantons: string[]; role_family: string; created: string;
    entry: boolean | null; remote: string | null; stale: boolean; languages: string[]; level: SeniorityGroup | null; estimated: boolean;
  }>(`WITH ${cte}
    SELECT j.id, radar_title(j.title) AS title, radar_employer_name(c.name) AS company, j.via_agency AS agency, ${cantonsSql('ca.label')} AS cantons, rf.label_en AS role_family,
      ${createdSql} AS created, j.is_entry_level AS entry, j.remote, 'stale' = ANY(j.quality_flags) AS stale,
      j.seniority_group AS level, EXISTS (SELECT 1 FROM radar_jobs e2 WHERE e2.id = j.id AND e2.date_estimated) AS estimated,
      ARRAY(SELECT concat_ws(' ', g.label_en, r.min_level) FROM (${statedLanguagesSql}) r JOIN radar_languages g ON g.code = r.language
        WHERE r.job_id = j.id ORDER BY ${languageOrderSql}) AS languages
    FROM j JOIN radar_companies c ON c.id = j.company_id JOIN radar_role_family_catalog rf ON rf.id = j.role_family_id
    ORDER BY j.created_at ${sort === 'oldest' ? 'ASC' : 'DESC'}, j.id
    LIMIT ${PAGE_SIZE} OFFSET ${(current - 1) * PAGE_SIZE}`, params.values)).rows;
  return {
    total, page: current, pages, first: total ? (current - 1) * PAGE_SIZE + 1 : 0,
    rows: rows.map(row => ({
      id: row.id, title: row.title, company: row.company, agency: row.agency, cantons: row.cantons, roleFamily: row.role_family,
      created: row.created, entry: row.entry, remote: row.remote, stale: row.stale, languages: row.languages,
      level: row.level, firstSeenDate: row.estimated,
    })),
  };
}

// The CSV -----------------------------------------------------------------------------------------------

const yesNo = (value: boolean | null) => (value === null ? 'unknown' : value ? 'yes' : 'no');
export const workloadLabel = (min: number | null, max: number | null) =>
  min === null && max === null ? null : min === max || max === null ? `${min}%` : min === null ? `${max}%` : `${min}–${max}%`;

/** Every matching job in the list's order, one row each. The link to the original posting only for staff. */
export async function jobsCsv(db: Connection, filter: Filter, { withUrl, sort = 'newest' }: { withUrl: boolean; sort?: JobSort }) {
  const params = new Params();
  const rows = (await db.query<{
    id: string; title: string; company: string; agency: boolean; cantons: string[]; role_family: string; occupation: string | null;
    entry: boolean | null; experience: number | null; education: string | null; remote: string | null;
    workload_min: number | null; workload_max: number | null; posting_language: string | null; languages: string[];
    hard: string[]; soft: string[]; created: string; stale: boolean; url: string | null;
    level: string | null; source: string; estimated: boolean;
  }>(`WITH ${jobsCte(filter, params)}
    SELECT j.id, radar_title(j.title) AS title, radar_employer_name(c.name) AS company, j.via_agency AS agency, ${cantonsSql('l.canton')} AS cantons, rf.label_en AS role_family,
      o.label_en AS occupation, j.is_entry_level AS entry, j.experience_min_years AS experience, e.label_en AS education, j.remote,
      j.workload_min, j.workload_max, j.posting_language,
      ARRAY(SELECT concat_ws(' ', r.language, r.min_level, CASE WHEN r.requirement <> 'unknown' THEN r.requirement END)
        FROM radar_job_languages_resolved r WHERE r.job_id = j.id
        ORDER BY ${languageOrderSql}) AS languages,
      ${skillsSql} AS hard,
      ARRAY(SELECT DISTINCT k.label_en FROM radar_job_skills s JOIN radar_skills k ON k.id = s.skill_id
        WHERE s.job_id = j.id AND k.kind = 'soft' AND s.origin <> 'inferred' ORDER BY k.label_en) AS soft,
      ${createdSql} AS created, 'stale' = ANY(j.quality_flags) AS stale, j.url,
      j.seniority_group AS level, j.source, EXISTS (SELECT 1 FROM radar_jobs e2 WHERE e2.id = j.id AND e2.date_estimated) AS estimated
    FROM j JOIN radar_companies c ON c.id = j.company_id JOIN radar_role_family_catalog rf ON rf.id = j.role_family_id
      LEFT JOIN radar_occupations o ON o.id = j.occupation_id LEFT JOIN radar_education_levels e ON e.id = j.education_level_id
    ORDER BY j.created_at ${sort === 'oldest' ? 'ASC' : 'DESC'}, j.id`, params.values)).rows;
  const head = ['Job id', 'Title', 'Employer', 'Via agency', 'Cantons', 'Role family', 'Occupation (ESCO)', 'Open to beginners',
    'Minimum experience (years)', 'Minimum education', 'Remote', 'Workload', 'Posting language', 'Languages', 'Hard skills', 'Soft skills',
    'Created', 'Stale', 'Level', 'Source', 'Created is the first-seen date', ...(withUrl ? ['Original posting'] : [])];
  return csv([head, ...rows.map(row => [
    row.id, row.title, row.company, yesNo(row.agency), row.cantons.join('; '), row.role_family, row.occupation, yesNo(row.entry),
    row.experience, row.education, row.remote, workloadLabel(row.workload_min, row.workload_max), row.posting_language,
    row.languages.join('; '), row.hard.join('; '), row.soft.join('; '), row.created, yesNo(row.stale), row.level ?? 'unknown', sourceName(row.source), yesNo(row.estimated), ...(withUrl ? [row.url] : []),
  ])]);
}

// One posting -------------------------------------------------------------------------------------------

export type Origin = 'source' | 'ai' | 'manual' | 'rule' | 'inferred' | 'none';
export type FieldStatus = 'agree' | 'refined' | 'ai_only' | 'source_only' | 'conflict' | 'none';
export const jobFields = ['is_it', 'role_family', 'occupation', 'entry_level', 'experience_min_years', 'education_level', 'remote', 'posting_language'] as const;
export type JobField = typeof jobFields[number];

export type FieldRow = {
  field: JobField;
  /** The value the metrics use, as text for people; null when nothing is known. */
  value: string | null;
  origin: Origin;
  status: FieldStatus;
  /** the source's value, when it differs from the one used. */
  source: string | null;
  quote: string | null;
};
export type SkillItem = { id: string; label: string; requirement: string; origins: Origin[]; quote: string | null };
export type ImpliedSkill = { id: string; label: string; from: string[] };
export type LanguageItem = { code: string; label: string; level: string | null; requirement: string; origin: Origin; quote: string | null };

export type JobDetail = {
  id: string; source: string; title: string; url: string | null;
  company: { id: string; name: string; agency: boolean };
  viaAgency: boolean; agencyReason: string | null;
  created: string; firstSeen: string; lastSeen: string;
  level: SeniorityGroup | null; firstSeenDate: boolean;
  /** Why the job is left out of every count, or null when it counts. */
  excluded: 'deleted' | 'duplicate' | 'not_it' | null;
  duplicateOf: string | null;
  cantons: { code: string; label: string }[];
  roleFamilyId: string; occupationId: string | null;
  workload: string | null; flags: string[];
  /** The posting text with personal data removed (text_clean); null when the source gave none. */
  text: string | null;
  fields: FieldRow[];
  hardSkills: SkillItem[]; implied: ImpliedSkill[]; softSkills: SkillItem[]; languages: LanguageItem[];
};

const originOrder: Origin[] = ['manual', 'ai', 'source', 'rule', 'inferred', 'none'];
const requirementOrder = (requirement: string) => (requirement === 'required' ? 0 : requirement === 'unknown' ? 1 : 2);

/** A posting with every value and where it came from; null when no job has this id. */
export async function jobDetail(db: Connection, id: string): Promise<JobDetail | null> {
  const job = (await db.query<{
    id: string; source: string; title: string; url: string | null; company_id: string; company: string; company_agency: boolean;
    via_agency: boolean; agency_reason: string | null; created: string; first_seen: string; last_seen: string; deleted: boolean;
    duplicate_of: string | null; is_it: boolean; role_family_id: string; occupation_id: string | null; is_entry_level: boolean | null;
    experience_min_years: number | null; education_level_id: string | null; remote: string | null; posting_language: string | null;
    workload_min: number | null; workload_max: number | null; quality_flags: string[]; text_clean: string | null; seniority_group: SeniorityGroup | null; date_estimated: boolean;
  }>(`SELECT j.id, j.source, radar_title(j.title) AS title, j.url, j.company_id, radar_employer_name(c.name) AS company, c.is_agency AS company_agency, j.via_agency, j.agency_reason,
      ${createdSql} AS created, j.first_seen::text AS first_seen, j.last_seen::text AS last_seen, j.deleted, j.duplicate_of, j.is_it,
      j.role_family_id, j.occupation_id, j.is_entry_level, j.experience_min_years, j.education_level_id, j.remote, j.posting_language,
      j.workload_min, j.workload_max, j.quality_flags, j.text_clean, j.seniority_group, j.date_estimated
    FROM radar_jobs j JOIN radar_companies c ON c.id = j.company_id WHERE j.id = $1`, [id])).rows[0];
  if (!job) return null;

  const stored = new Map((await db.query<{
    field: JobField; source: string | null; ai: string | null; resolved: string | null; origin: Origin; status: FieldStatus; quote: string | null;
  }>(`SELECT field, source_value #>> '{}' AS source, ai_value #>> '{}' AS ai, resolved_value #>> '{}' AS resolved, resolved_origin AS origin,
      status, ai_evidence AS quote FROM radar_job_fields WHERE job_id = $1`, [id])).rows.map(row => [row.field, row]));
  const labels = await valueLabels(db, [job.occupation_id, stored.get('occupation')?.source ?? null]);
  // The values the metrics use live on the job; the fields table says where each came from.
  const used: Record<JobField, unknown> = {
    is_it: job.is_it, role_family: job.role_family_id, occupation: job.occupation_id, entry_level: job.is_entry_level,
    experience_min_years: job.experience_min_years, education_level: job.education_level_id, remote: job.remote,
    posting_language: job.posting_language,
  };
  const fields = jobFields.map((field): FieldRow => {
    const row = stored.get(field);
    const value = display(field, used[field], labels);
    const src = row?.source == null ? null : display(field, parse(field, row.source), labels);
    return {
      field, value, origin: value === null ? 'none' : row?.origin ?? 'none', status: row?.status ?? 'none',
      source: src !== null && src !== value ? src : null,
      quote: row && row.ai !== null && row.quote && display(field, parse(field, row.ai), labels) === value ? row.quote : null,
    };
  });

  const skillRows = (await db.query<{
    id: string; label: string; kind: string; level: string | null; origin: Origin; requirement: string; evidence: string | null; inferred_from: string[] | null;
  }>(`SELECT s.skill_id AS id, radar_label(k.label_en) AS label, k.kind, k.level, s.origin, s.requirement, s.evidence, s.inferred_from
    FROM radar_job_skills s JOIN radar_skills k ON k.id = s.skill_id WHERE s.job_id = $1 ORDER BY k.label_en`, [id])).rows;
  const skillLabels = new Map(skillRows.map(row => [row.id, row.label]));
  const missing = [...new Set(skillRows.flatMap(row => row.inferred_from ?? []))].filter(from => !skillLabels.has(from));
  if (missing.length) {
    for (const row of (await db.query<{ id: string; label: string }>('SELECT id, label_en AS label FROM radar_skills WHERE id = ANY($1::text[])', [missing])).rows) {
      skillLabels.set(row.id, row.label);
    }
  }
  const stated = (kind: string) => {
    const items = new Map<string, SkillItem>();
    for (const row of skillRows.filter(row => row.kind === kind && row.origin !== 'inferred')) {
      const item = items.get(row.id) ?? { id: row.id, label: row.label, requirement: 'unknown', origins: [], quote: null };
      item.origins.push(row.origin);
      if (requirementOrder(row.requirement) < requirementOrder(item.requirement)) item.requirement = row.requirement;
      item.quote ??= row.evidence;
      items.set(row.id, item);
    }
    for (const item of items.values()) item.origins.sort((a, b) => originOrder.indexOf(a) - originOrder.indexOf(b));
    return [...items.values()].sort((a, b) => requirementOrder(a.requirement) - requirementOrder(b.requirement) || a.label.localeCompare(b.label));
  };
  const hardSkills = stated('hard');
  const named = new Set(hardSkills.map(item => item.id));
  const implied = skillRows.filter(row => row.origin === 'inferred' && row.kind === 'hard' && !named.has(row.id))
    .map(row => ({ id: row.id, label: row.label, from: (row.inferred_from ?? []).map(from => skillLabels.get(from) ?? from) }));

  const languages = (await db.query<{ code: string; label: string; level: string | null; requirement: string; origin: Origin; quote: string | null }>(
    `SELECT r.language AS code, l.label_en AS label, r.min_level AS level, r.requirement, r.resolved_origin AS origin, r.evidence AS quote
    FROM radar_job_languages_resolved r JOIN radar_languages l ON l.code = r.language WHERE r.job_id = $1
    ORDER BY ${languageOrderSql}`, [id])).rows;

  const cantons = (await db.query<{ code: string; label: string }>(`SELECT l.canton AS code, c.label FROM radar_job_locations l
    JOIN radar_cantons c ON c.code = l.canton WHERE l.job_id = $1 ORDER BY l.is_primary DESC, c.label`, [id])).rows;

  return {
    id: job.id, source: job.source, title: job.title, url: job.url,
    company: { id: job.company_id, name: job.company, agency: job.company_agency },
    viaAgency: job.via_agency, agencyReason: job.agency_reason,
    created: job.created, firstSeen: job.first_seen, lastSeen: job.last_seen,
    level: job.seniority_group, firstSeenDate: job.date_estimated,
    excluded: job.deleted ? 'deleted' : job.duplicate_of ? 'duplicate' : !job.is_it ? 'not_it' : null,
    duplicateOf: job.duplicate_of,
    cantons, roleFamilyId: job.role_family_id, occupationId: job.occupation_id,
    workload: workloadLabel(job.workload_min, job.workload_max), flags: job.quality_flags, text: job.text_clean,
    fields, hardSkills, implied, softSkills: stated('soft'), languages,
  };
}

/** Labels of the reference ids a field can hold. */
async function valueLabels(db: Connection, occupations: (string | null)[]) {
  const rows = (await db.query<{ id: string; label: string }>(`SELECT id, label_en AS label FROM radar_role_family_catalog
    UNION ALL SELECT id, label_en FROM radar_education_levels
    UNION ALL SELECT 'lang:' || code, label_en FROM radar_languages
    UNION ALL SELECT id, label_en FROM radar_occupations WHERE id = ANY($1::text[])`, [occupations.filter(Boolean)])).rows;
  return new Map(rows.map(row => [row.id, row.label]));
}

/** A stored jsonb value, read back as text, as the job column holds it. */
function parse(field: JobField, text: string): unknown {
  if (field === 'is_it' || field === 'entry_level') return text === 'true' ? true : text === 'false' ? false : null;
  if (field === 'experience_min_years') return Number.isFinite(Number(text)) ? Number(text) : null;
  return text;
}

const remoteLabels: Record<string, string> = { onsite: 'On site', hybrid: 'Hybrid', remote: 'Remote' };

function display(field: JobField, value: unknown, labels: Map<string, string>): string | null {
  if (value === null || value === undefined || value === '') return null;
  switch (field) {
    case 'is_it': return value ? 'Yes' : 'No';
    case 'entry_level': return value ? 'Yes' : 'No';
    case 'experience_min_years': {
      const years = Number(value);
      return `${years} ${years === 1 ? 'year' : 'years'}`;
    }
    case 'remote': return remoteLabels[String(value)] ?? String(value);
    case 'posting_language': return labels.get(`lang:${value}`) ?? String(value);
    default: return labels.get(String(value)) ?? String(value);
  }
}
