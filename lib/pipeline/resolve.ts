// The resolve step (docs/data-model.md §4, §7): a pure function of the source values, the valid AI values, the
// manual values and the configuration. It fills resolved_value, resolved_origin and status in radar_job_fields,
// copies the resolved values into radar_jobs, and opens or closes issues. It can be re-run at any time.
// Until AI enrichment (step 6) runs, the AI values are absent and the source values and rules decide.

import type { Connection } from '../data/db';
import type { FieldStatus, ResolvedField, ResolvedOrigin, Seniority } from '../domain/vocabulary';
import { resolvedFields, seniorities, seniorityGroupOf } from '../domain/vocabulary';
import { textSignal, titleSignal, type EntryTerms } from './rules/entry-level';
import { alwaysIt, readTitleRules, type TitleRules } from './rules/it-titles';
import { bulkInsert } from './sql';

export const POSTING_LANGUAGES = ['de', 'fr', 'it', 'en'];
export const OTHER_IT = 'rf:other-it';
export const NON_IT = 'rf:non-it';

export type FamilyInfo = { id: string; is_it: boolean; catch_all: boolean; refines: string[] };
export type ResolveConfig = { families: ReadonlyMap<string, FamilyInfo>; entry: EntryTerms; titles?: TitleRules };

/** A person's answer that the posting does not say, stored as a manual value: it wins over AI and source and is empty. */
export const NOT_STATED = 'not stated';

export type FieldValues = { source_value: unknown; ai_value: unknown; manual_value: unknown };
export type OccupationCandidate = { occupation_id: string; family_id: string };
export type JobInput = {
  id: string;
  title: string;
  /** PII-stripped text, for the entry-level phrases. */
  text: string | null;
  fields: Partial<Record<ResolvedField, FieldValues>>;
  /** Occupations of the job's mapped JOB tags, in the source order. */
  candidates: OccupationCandidate[];
  /** False for a source that is not IT-only: with no value at all the job does not count as IT until the AI has read it. Default true. */
  itByDefault?: boolean;
};
export type FieldResult = { resolved_value: unknown; resolved_origin: ResolvedOrigin; status: FieldStatus };
export type IssueDraft = { kind: 'conflict' | 'consistency'; field: ResolvedField; detail: Record<string, unknown> };
export type Resolution = { fields: Record<ResolvedField, FieldResult>; issues: IssueDraft[] };

const present = (value: unknown) => value !== null && value !== undefined;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** How the source and AI values relate, judged against the resolved value when only one of them exists. */
function compare(src: unknown, ai: unknown, resolved: unknown): FieldStatus {
  if (present(src) && present(ai)) return same(src, ai) ? 'agree' : 'conflict';
  if (present(src)) return present(resolved) && !same(resolved, src) ? 'conflict' : 'source_only';
  if (present(ai)) return present(resolved) && !same(resolved, ai) ? 'conflict' : 'ai_only';
  return 'none';
}

const result = (resolved_value: unknown, resolved_origin: ResolvedOrigin, status: FieldStatus): FieldResult => ({
  resolved_value: present(resolved_value) && resolved_value !== NOT_STATED ? resolved_value : null,
  resolved_origin: present(resolved_value) ? resolved_origin : 'none', status,
});

export function resolveJob(job: JobInput, config: ResolveConfig): Resolution {
  const get = (field: ResolvedField) => job.fields[field] ?? { source_value: null, ai_value: null, manual_value: null };
  const fields = {} as Record<ResolvedField, FieldResult>;
  const issues: IssueDraft[] = [];

  // Fields that only the AI or a person can fill.
  for (const field of ['experience_min_years', 'education_level', 'remote'] as const) {
    const { ai_value: ai, manual_value: manual } = get(field);
    fields[field] = present(manual) ? result(manual, 'manual', compare(null, ai, manual === NOT_STATED ? null : manual))
      : result(ai, 'ai', compare(null, ai, ai));
  }

  // Posting language: the source when it is one of the four posting languages, otherwise the AI.
  {
    const { source_value, ai_value: ai, manual_value: manual } = get('posting_language');
    const src = typeof source_value === 'string' && POSTING_LANGUAGES.includes(source_value) ? source_value : null;
    const [value, origin]: [unknown, ResolvedOrigin] = present(manual) ? [manual, 'manual'] : present(src) ? [src, 'source'] : [ai, 'ai'];
    fields.posting_language = result(value, origin, compare(src, ai, value));
  }

  // IT or not: a value set by hand, then a title the team has decided on (config/it-titles.csv), then agreement, else the single value; on a conflict the AI wins (the spot check found it more
  // accurate, data-model §8); nothing at all → IT for a source that holds IT only (x28), otherwise not IT until the AI reads it.
  {
    const { source_value: src, ai_value: ai, manual_value: manual } = get('is_it');
    const decided = !present(manual) && config.titles !== undefined && alwaysIt(job.title, config.titles);
    const [value, origin]: [unknown, ResolvedOrigin] = present(manual) ? [manual, 'manual']
      : decided ? [true, 'rule']
      : present(src) && present(ai) && src !== ai ? [ai, 'ai']
        : present(src) ? [src, 'source'] : present(ai) ? [ai, 'ai'] : [job.itByDefault ?? true, 'rule'];
    // A decided title settles the disagreement: no conflict is left for a person.
    fields.is_it = result(value, origin, decided && (src === false || ai === false) ? 'refined' : compare(src, ai, value));
  }
  const isIt = fields.is_it.resolved_value !== false;

  // Role family.
  {
    const { source_value, ai_value, manual_value: manual } = get('role_family');
    const family = (value: unknown) => typeof value === 'string' ? config.families.get(value) : undefined;
    const specific = (value: unknown) => Boolean(family(value) && !family(value)!.catch_all);
    let value: unknown;
    let origin: ResolvedOrigin;
    let status: FieldStatus;
    if (present(manual)) {
      [value, origin, status] = [manual, 'manual', compare(source_value, ai_value, manual)];
    } else if (!isIt) {
      value = NON_IT;
      origin = source_value === NON_IT ? 'source' : ai_value === NON_IT ? 'ai' : 'rule';
      status = compare(source_value, ai_value, value);
    } else {
      // A non-IT family cannot stand for an IT job: treat it as no answer.
      const src = family(source_value)?.is_it ? source_value : null;
      const ai = family(ai_value)?.is_it ? ai_value : null;
      if (present(src) && present(ai) && src !== ai) {
        const refines = specific(ai) && (!specific(src) || family(ai)!.refines.includes(src as string));
        [value, origin, status] = refines ? [ai, 'ai', 'refined'] : [ai, 'ai', 'conflict'];
      } else if (present(src)) [value, origin, status] = [src, 'source', present(ai) ? 'agree' : 'source_only'];
      else if (present(ai)) [value, origin, status] = [ai, 'ai', 'ai_only'];
      else [value, origin, status] = [OTHER_IT, 'rule', 'none'];
    }
    fields.role_family = result(value, origin, status);
  }

  // Occupation: the first mapped JOB tag (IT occupations first, as in sources/x28/project.ts), unless another JOB tag of
  // the job belongs to the AI's family.
  {
    const { manual_value: manual } = get('occupation');
    const aiFamily = fields.role_family.resolved_origin === 'ai' ? fields.role_family.resolved_value : null;
    const pick = job.candidates.find(candidate => candidate.family_id === aiFamily) ?? job.candidates[0];
    fields.occupation = present(manual) ? result(manual, 'manual', pick ? 'source_only' : 'none')
      : result(pick?.occupation_id ?? null, 'source', pick ? 'source_only' : 'none');
  }

  // Entry level: the decision order of data-model §4.
  {
    const { source_value, ai_value, manual_value: manual } = get('entry_level');
    const src = source_value === true ? true : null; // a source only ever says JUNIOR; null never means false
    const ai = typeof ai_value === 'boolean' ? ai_value : null; // "unknown" counts as no answer
    const experience = fields.experience_min_years.resolved_value;
    const years = typeof experience === 'number' ? experience : null;
    const title = titleSignal(job.title, config.entry);
    const entryRule = title === 'entry' || textSignal(job.text, config.entry);
    let value: boolean | null;
    let origin: ResolvedOrigin;
    if (manual === NOT_STATED) [value, origin] = [null, 'manual'];
    else if (present(manual)) [value, origin] = [manual as boolean, 'manual'];
    else if (years !== null && years >= 3) {
      [value, origin] = [false, 'rule'];
      if (src === true || ai === true || entryRule) {
        issues.push({ kind: 'consistency', field: 'entry_level', detail: { experience_min_years: years, source: src, ai, entry_keyword: entryRule } });
      }
    } else if (ai !== null) [value, origin] = [ai, 'ai'];
    else if (title === 'senior') [value, origin] = [false, 'rule'];
    else if (years !== null && years <= 1) [value, origin] = [true, 'rule'];
    else if (entryRule) [value, origin] = [true, 'rule'];
    else if (years !== null && years >= 2) [value, origin] = [false, 'rule'];
    else if (src) [value, origin] = [true, 'source'];
    else [value, origin] = [null, 'none'];
    // Kept as the person's answer even though it is empty.
    fields.entry_level = origin === 'manual' && value === null
      ? { resolved_value: null, resolved_origin: 'manual', status: compare(src, ai, null) }
      : result(value, origin, compare(src, ai, value));
  }

  // Seniority: the finer label (docs/data-pipeline-plan.md §5). A person's value wins, then the AI's, then the source's.
  // The label never contradicts the resolved entry level, which has its own rules above: an entry level says junior,
  // and a not-entry level says mid (or senior when the title says so). A job with no label and no entry level has no level.
  {
    const { source_value, ai_value, manual_value: manual } = get('seniority');
    const label = (value: unknown): Seniority | null => typeof value === 'string' && (seniorities as readonly string[]).includes(value) ? value as Seniority : null;
    const group = (value: Seniority | null) => value ? seniorityGroupOf(value) : null;
    const [source, ai] = [label(source_value), label(ai_value)];
    let value: Seniority | null;
    let origin: ResolvedOrigin;
    if (present(manual)) [value, origin] = [label(manual), 'manual'];
    else if (ai) [value, origin] = [ai, 'ai'];
    else if (source) [value, origin] = [source, 'source'];
    else [value, origin] = [null, 'none'];
    const entry = fields.entry_level.resolved_value;
    if (origin !== 'manual') {
      if (entry === true && group(value) !== 'junior') [value, origin] = ['junior', 'rule'];
      else if (entry === false && group(value) === 'junior') [value, origin] = [titleSignal(job.title, config.entry) === 'senior' ? 'senior' : 'mid', 'rule'];
    }
    fields.seniority = result(value, origin, compare(group(source), group(ai), group(value)));
  }

  // A disagreement nobody has settled by hand becomes a conflict issue, unless a consistency issue covers it.
  for (const field of resolvedFields) {
    const { status, resolved_origin, resolved_value } = fields[field];
    // The entry level carries the issue for a level that disagrees: one issue, not two.
    if (field === 'seniority') continue;
    if (status !== 'conflict' || resolved_origin === 'manual' || issues.some(issue => issue.field === field)) continue;
    const { source_value, ai_value } = get(field);
    issues.push({ kind: 'conflict', field, detail: { source: source_value ?? null, ai: ai_value ?? null, resolved: resolved_value, origin: resolved_origin } });
  }
  return { fields, issues };
}

// Database side --------------------------------------------------------------------------------------

const jobColumns: Record<ResolvedField, string> = {
  is_it: 'is_it', role_family: 'role_family_id', occupation: 'occupation_id', entry_level: 'is_entry_level', seniority: 'seniority',
  experience_min_years: 'experience_min_years', education_level: 'education_level_id', remote: 'remote',
  posting_language: 'posting_language',
};

export async function readFamilies(db: Connection) {
  const { rows } = await db.query<FamilyInfo>('SELECT id, is_it, catch_all, refines FROM radar_role_family_catalog');
  return new Map(rows.map(row => [row.id, row]));
}

/** Resolves the given jobs and writes the results. Returns the number of open issues it left for them. */
export async function applyResolution(db: Connection, jobIds: string[], config: ResolveConfig) {
  if (!jobIds.length) return { jobs: 0, issues: 0 };
  // A source without a profile (x28, the demo data, tests) is IT-only, as before.
  const titles = config.titles ?? await readTitleRules();
  const jobs = (await db.query<{ id: string; title: string; text_clean: string | null; it_only: boolean }>(
    `SELECT j.id, j.title, j.text_clean, coalesce(p.it_only, true) AS it_only FROM radar_jobs j
     LEFT JOIN radar_source_profiles p ON p.source = j.source WHERE j.id = ANY($1::text[])`, [jobIds])).rows;
  const fieldRows = (await db.query<FieldValues & { job_id: string; field: ResolvedField }>(
    'SELECT job_id, field, source_value, ai_value, manual_value FROM radar_job_fields WHERE job_id = ANY($1::text[])', [jobIds])).rows;
  const candidateRows = (await db.query<OccupationCandidate & { job_id: string }>(
    `SELECT t.job_id, m.concept_id AS occupation_id, f.family_id
     FROM radar_job_tags t
     JOIN radar_source_tag_map m ON m.source = 'x28' AND m.tag_type = t.tag_type AND m.tag_id = t.tag_id
       AND m.concept_type = 'occupation' AND m.concept_id IS NOT NULL
     JOIN radar_occupation_families f ON f.occupation_id = m.concept_id
     JOIN radar_role_family_catalog c ON c.id = f.family_id
     WHERE t.tag_type = 'JOB' AND t.job_id = ANY($1::text[])
     ORDER BY t.job_id, c.is_it DESC, t.position`, [jobIds])).rows;

  const inputs = new Map<string, JobInput>(jobs.map(job => [job.id, { id: job.id, title: job.title, text: job.text_clean, fields: {}, candidates: [], itByDefault: job.it_only }]));
  for (const row of fieldRows) inputs.get(row.job_id)!.fields[row.field] = row;
  for (const row of candidateRows) inputs.get(row.job_id)!.candidates.push({ occupation_id: row.occupation_id, family_id: row.family_id });

  const fieldUpdates: Record<string, unknown>[] = [];
  const jobUpdates: Record<string, unknown>[] = [];
  const issues: Record<string, unknown>[] = [];
  for (const input of inputs.values()) {
    const resolution = resolveJob(input, { ...config, titles });
    const columns: Record<string, unknown> = { id: input.id };
    for (const field of resolvedFields) {
      const { resolved_value, resolved_origin, status } = resolution.fields[field];
      fieldUpdates.push({ job_id: input.id, field, resolved_value, resolved_origin, status });
      columns[jobColumns[field]] = resolved_value;
    }
    columns.seniority_group = typeof columns.seniority === 'string' ? seniorityGroupOf(columns.seniority as Seniority) : null;
    jobUpdates.push(columns);
    for (const issue of resolution.issues) issues.push({ job_id: input.id, kind: issue.kind, field: issue.field, detail: issue.detail });
  }

  await bulkInsert(db, 'radar_job_fields',
    [['job_id', 'text'], ['field', 'text'], ['resolved_value', 'jsonb'], ['resolved_origin', 'text'], ['status', 'text']],
    fieldUpdates, { conflict: ['job_id', 'field'] });
  for (let start = 0; start < jobUpdates.length; start += 1000) {
    await db.query(
      `UPDATE radar_jobs j SET is_it = t.is_it, role_family_id = t.role_family_id, occupation_id = t.occupation_id,
         is_entry_level = t.is_entry_level, seniority = t.seniority, seniority_group = t.seniority_group, experience_min_years = t.experience_min_years,
         education_level_id = t.education_level_id, remote = t.remote, posting_language = t.posting_language
       FROM jsonb_to_recordset($1::jsonb) AS t(id text, is_it boolean, role_family_id text, occupation_id text,
         is_entry_level boolean, seniority text, seniority_group text, experience_min_years real, education_level_id text, remote text, posting_language text)
       WHERE j.id = t.id`, [JSON.stringify(jobUpdates.slice(start, start + 1000))]);
  }

  // Issues: refresh the open ones that still apply, open new ones, close the ones that no longer apply.
  await db.query(
    `UPDATE radar_issues SET status = 'resolved', resolution = 'no longer applies after re-resolving', resolved_at = now()
     WHERE status = 'open' AND kind IN ('conflict', 'consistency') AND job_id = ANY($1::text[])
       AND (job_id, kind, field) NOT IN (SELECT job_id, kind, field FROM jsonb_to_recordset($2::jsonb) AS t(job_id text, kind text, field text))`,
    [jobIds, JSON.stringify(issues)]);
  for (let start = 0; start < issues.length; start += 1000) {
    await db.query(
      `INSERT INTO radar_issues(job_id, kind, field, detail)
       SELECT job_id, kind, field, detail FROM jsonb_to_recordset($1::jsonb) AS t(job_id text, kind text, field text, detail jsonb)
       ON CONFLICT ((coalesce(job_id, '')), kind, (coalesce(field, ''))) WHERE status = 'open' DO UPDATE SET detail = excluded.detail`,
      [JSON.stringify(issues.slice(start, start + 1000))]);
  }
  return { jobs: inputs.size, issues: issues.length };
}
