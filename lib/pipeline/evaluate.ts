// Accuracy from the spot check (plan step 7, `npm run evaluate`): per field, for the source and for the AI as the
// reviewer saw it, then for every model with stored answers, scored against the same truth: the correct values
// the reviewer picked, and the list items judged right or wrong.

import type { Connection } from '../data/db';
import { ENRICH_PROMPT_VERSION } from '../ai/enrich-job';
import type { Enrichment } from '../ai/verify';
import { appliedModel, resolveToolNames } from './enrich';
import { listFields, valueFields, sourceValueFields, type CheckMode, type ListField, type Subject, type ValueField, type Verdict } from './review';

export type ValueScore = { right: number; wrong: number; missed: number; accuracy: number | null };
export type ListScore = { right: number; wrong: number; missed: number; unjudged: number; precision: number | null; recall: number | null };
export type Evaluation = {
  reviewed_jobs: number;
  reviewers: string[];
  applied_model: string | null;
  values: { field: ValueField; ai: ValueScore; source: ValueScore | null }[];
  lists: { field: ListField; ai: ListScore; source: ListScore }[];
  models: { model: string; jobs: number; values: Record<ValueField, ValueScore>; lists: Record<ListField, ListScore> }[];
};

const ratio = (part: number, whole: number) => (whole ? part / whole : null);
const valueScore = (counts: Record<Verdict, number>): ValueScore =>
  ({ ...counts, accuracy: ratio(counts.right, counts.right + counts.wrong + counts.missed) });
const listScore = (counts: Record<Verdict, number>, unjudged = 0): ListScore =>
  ({ ...counts, unjudged, precision: ratio(counts.right, counts.right + counts.wrong), recall: ratio(counts.right, counts.right + counts.missed) });
const zero = () => ({ right: 0, wrong: 0, missed: 0 });

/** `mode`: only the checks chosen that way; by default all of them. */
export async function evaluateSpotChecks(db: Connection, mode?: CheckMode): Promise<Evaluation> {
  // One reviewer per posting: the first who checked it. Later reviewers do not count twice.
  const all = (await db.query<{ job_id: string; field: string; item: string; subject: Subject; verdict: Verdict; reviewer: string; first: string }>(
    `SELECT job_id, field, item, subject, verdict, reviewer,
       first_value(reviewer) OVER (PARTITION BY job_id ORDER BY first_check, reviewer) AS first
     FROM (SELECT *, min(checked_at) OVER (PARTITION BY job_id, reviewer) AS first_check FROM radar_spot_checks
       WHERE $1::text IS NULL OR mode = $1) s
     ORDER BY job_id`, [mode ?? null])).rows;
  const rows = all.filter(row => row.reviewer === row.first);
  const count = (field: string, subject: Subject) => {
    const counts = zero();
    for (const row of rows) if (row.field === field && row.subject === subject) counts[row.verdict]++;
    return counts;
  };
  const values = valueFields.map(field => ({
    field, ai: valueScore(count(field, 'ai')), source: sourceValueFields.includes(field) ? valueScore(count(field, 'source')) : null,
  }));
  const lists = listFields.map(field => ({ field, ai: listScore(count(field, 'ai')), source: listScore(count(field, 'source')) }));

  // The truth per job, from the same reviewer.
  type Truth = { values: Partial<Record<ValueField, unknown>>; right: Record<ListField, Set<string>>; wrong: Record<ListField, Set<string>> };
  const truths = new Map<string, Truth>();
  for (const row of rows) {
    if (!truths.has(row.job_id)) {
      truths.set(row.job_id, { values: {}, right: { skills: new Set(), soft_skills: new Set(), languages: new Set() }, wrong: { skills: new Set(), soft_skills: new Set(), languages: new Set() } });
    }
    const truth = truths.get(row.job_id)!;
    if ((valueFields as readonly string[]).includes(row.field)) truth.values[row.field as ValueField] = JSON.parse(row.item);
    else if ((listFields as readonly string[]).includes(row.field)) truth[row.verdict === 'wrong' ? 'wrong' : 'right'][row.field as ListField].add(row.item);
  }

  // Every model with answers for the checked postings, scored on the same truth.
  const answers = (await db.query<{ job_id: string; model: string; response: Enrichment }>(
    `SELECT DISTINCT ON (j.id, e.model) j.id AS job_id, e.model, e.response FROM radar_jobs j
     JOIN radar_enrichments e ON e.text_hash = j.text_hash AND e.prompt_version = $2 AND e.valid
     WHERE j.id = ANY($1::text[]) ORDER BY j.id, e.model, e.created_at DESC`, [[...truths.keys()], ENRICH_PROMPT_VERSION])).rows;
  const toolIds = await resolveToolNames(db, answers.flatMap(answer => answer.response.tools.map(tool => tool.name)));
  const models = new Map<string, Evaluation['models'][number] & { counts: { values: Record<ValueField, Record<Verdict, number>>; lists: Record<ListField, Record<Verdict, number>>; unjudged: Record<ListField, number> } }>();
  for (const { job_id, model, response } of answers) {
    if (!models.has(model)) {
      models.set(model, {
        model, jobs: 0, values: {} as Record<ValueField, ValueScore>, lists: {} as Record<ListField, ListScore>,
        counts: {
          values: Object.fromEntries(valueFields.map(field => [field, zero()])) as Record<ValueField, Record<Verdict, number>>,
          lists: Object.fromEntries(listFields.map(field => [field, zero()])) as Record<ListField, Record<Verdict, number>>,
          unjudged: { skills: 0, soft_skills: 0, languages: 0 },
        },
      });
    }
    const entry = models.get(model)!;
    entry.jobs++;
    const truth = truths.get(job_id)!;
    const given: Record<ValueField, unknown> = {
      is_it: response.is_it?.value ?? null, role_family: response.role_family?.value ?? null, entry_level: response.entry_level.value,
      experience_min_years: response.experience_min_years?.value ?? null, education_level: response.education_level?.value ?? null, remote: response.remote?.value ?? null,
    };
    for (const field of valueFields) {
      if (!(field in truth.values)) continue;
      const expected = truth.values[field] ?? null;
      const verdict: Verdict = JSON.stringify(given[field]) === JSON.stringify(expected) ? 'right' : given[field] === null ? 'missed' : 'wrong';
      entry.counts.values[field][verdict]++;
    }
    const named: Record<ListField, Set<string>> = {
      skills: new Set(response.tools.map(tool => toolIds.get(tool.name)).filter((id): id is string => Boolean(id) && id !== 'not-a-tool')),
      soft_skills: new Set(response.soft_skills.map(skill => skill.id)),
      languages: new Set(response.languages.map(language => language.code)),
    };
    for (const field of listFields) {
      const counts = entry.counts.lists[field];
      for (const id of named[field]) {
        if (truth.right[field].has(id)) counts.right++;
        else if (truth.wrong[field].has(id)) counts.wrong++;
        else entry.counts.unjudged[field]++;
      }
      for (const id of truth.right[field]) if (!named[field].has(id)) counts.missed++;
    }
  }
  return {
    reviewed_jobs: truths.size,
    reviewers: [...new Set(all.map(row => row.reviewer))],
    applied_model: await appliedModel(db),
    values, lists,
    models: [...models.values()].sort((a, b) => a.model.localeCompare(b.model)).map(({ counts, ...entry }) => ({
      ...entry,
      values: Object.fromEntries(valueFields.map(field => [field, valueScore(counts.values[field])])) as Record<ValueField, ValueScore>,
      lists: Object.fromEntries(listFields.map(field => [field, listScore(counts.lists[field], counts.unjudged[field])])) as Record<ListField, ListScore>,
    })),
  };
}
