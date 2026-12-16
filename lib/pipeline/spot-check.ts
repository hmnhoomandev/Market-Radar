// Checking postings by eye on the Quality tab (docs/guided-data-plan.md §5): which postings to open, saving the
// verdicts with the way they were chosen, storing corrections as manual values, and the score.

import { ENRICH_PROMPT_VERSION } from '../ai/enrich-job';
import type { Connection } from '../data/db';
import { appliedModel } from './enrich';
import { readEntryTerms } from './rules/entry-level';
import { applyResolution, NOT_STATED, readFamilies } from './resolve';
import { saveReview, valueFields, type CheckMode, type ReviewInput, type ValueField } from './review';

export const CHECK_SIZE = 5;
/** Below this many postings the score is a count: a percentage would sound surer than it is. */
export const PERCENT_FROM = 20;

const sixFields = valueFields.map(field => `'${field}'`).join(', ');

/** A posting that a check can show: counted on the market pages and answered by the applied model ($1, $2). */
const answered = `EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.model = $1 AND e.prompt_version = $2 AND e.valid)`;

/** Why the AI may be wrong here: the model reports no confidence, so these signals stand in for doubt. */
const doubtful = `(EXISTS (SELECT 1 FROM radar_job_fields f WHERE f.job_id = j.id AND f.field IN (${sixFields}) AND f.status = 'conflict')
  OR EXISTS (SELECT 1 FROM radar_issues i WHERE i.job_id = j.id AND i.status = 'open' AND i.kind IN ('consistency', 'invalid_ai')))`;

/** Up to `limit` postings nobody has checked, in random order. */
export async function pickPostings(db: Connection, mode: 'random' | 'doubtful', source: string | null, limit = CHECK_SIZE) {
  const model = await appliedModel(db);
  if (!model) return [];
  return (await db.query<{ id: string }>(
    `SELECT j.id FROM radar_universe u JOIN radar_jobs j ON j.id = u.id
     WHERE ${answered} AND ($3::text IS NULL OR j.source = $3)
       AND NOT EXISTS (SELECT 1 FROM radar_spot_checks s WHERE s.job_id = j.id)
       ${mode === 'doubtful' ? `AND ${doubtful}` : ''}
     ORDER BY random() LIMIT $4`, [model, ENRICH_PROMPT_VERSION, source, limit])).rows.map(row => row.id);
}

/** Postings whose title or employer holds the words, newest first. */
export async function searchPostings(db: Connection, words: string, source: string | null) {
  const model = await appliedModel(db);
  const text = words.trim().replace(/[\\%_]/g, '\\$&');
  if (!model || !text) return [];
  return (await db.query<{ id: string; title: string; company: string; checked: boolean }>(
    `SELECT j.id, j.title, c.name AS company, EXISTS (SELECT 1 FROM radar_spot_checks s WHERE s.job_id = j.id) AS checked
     FROM radar_universe u JOIN radar_jobs j ON j.id = u.id JOIN radar_companies c ON c.id = j.company_id
     WHERE ${answered} AND ($3::text IS NULL OR j.source = $3) AND (j.title ILIKE $4 OR c.name ILIKE $4)
     ORDER BY j.created_at DESC, j.id LIMIT 30`, [model, ENRICH_PROMPT_VERSION, source, `%${text}%`])).rows;
}

/**
 * Saves a check and lets its corrections count: a value that differs from what the pages show is stored as a manual
 * value, which wins over the AI and the source (resolve.ts). Returns how many values were corrected.
 */
export async function saveCheck(db: Connection, jobId: string, reviewer: string, input: ReviewInput, mode: CheckMode) {
  await saveReview(db, jobId, reviewer, input, mode);
  const shown = new Map((await db.query<{ field: ValueField; resolved_value: unknown }>(
    `SELECT field, resolved_value FROM radar_job_fields WHERE job_id = $1 AND field IN (${sixFields})`, [jobId])).rows
    .map(row => [row.field, row.resolved_value ?? null]));
  const corrections = valueFields.filter(field => field in input.values && JSON.stringify(input.values[field] ?? null) !== JSON.stringify(shown.get(field) ?? null))
    .map(field => ({ field, value: input.values[field] ?? NOT_STATED }));
  if (!corrections.length) return 0;
  await db.transaction(async tx => {
    await tx.query(
      `INSERT INTO radar_job_fields(job_id, field, manual_value)
       SELECT $1, field, value FROM jsonb_to_recordset($2::jsonb) AS t(field text, value jsonb)
       ON CONFLICT (job_id, field) DO UPDATE SET manual_value = excluded.manual_value`, [jobId, JSON.stringify(corrections)]);
    await applyResolution(tx, [jobId], { families: await readFamilies(tx), entry: await readEntryTerms() });
  });
  return corrections.length;
}

export type Score = { postings: number; right: number; values: number; weakest: { field: ValueField; right: number; values: number } | null };

/** How often the AI was right in the checks chosen at random, or in the given postings of one reviewer. */
export async function checkScore(db: Connection, only?: { ids: string[]; reviewer: string }): Promise<Score> {
  const rows = (await db.query<{ job_id: string; field: ValueField; verdict: string }>(
    `SELECT job_id, field, verdict FROM (
       SELECT job_id, field, verdict, reviewer, first_value(reviewer) OVER (PARTITION BY job_id ORDER BY checked_at, reviewer) AS first
       FROM radar_spot_checks
       WHERE subject = 'ai' AND field IN (${sixFields}) AND ${only ? 'job_id = ANY($1::text[]) AND reviewer = $2' : "mode = 'random'"}
     ) s WHERE reviewer = first`, only ? [only.ids, only.reviewer] : [])).rows;
  const fields = valueFields.map(field => {
    const mine = rows.filter(row => row.field === field);
    return { field, right: mine.filter(row => row.verdict === 'right').length, values: mine.length };
  });
  const weakest = fields.filter(row => row.values > row.right).sort((a, b) => a.right / a.values - b.right / b.values)[0] ?? null;
  return { postings: new Set(rows.map(row => row.job_id)).size, right: rows.filter(row => row.verdict === 'right').length, values: rows.length, weakest };
}
