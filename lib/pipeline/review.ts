// Spot check (plan §7, step 7): a stratified sample of 20 enriched postings that a person checks on /review.
// For each value field the reviewer picks the correct value; every list item the AI or the source named is right unless
// marked wrong. The verdicts are stored per subject (ai, source) in radar_spot_checks, with the correct value as
// the item of value fields, so that evaluate.ts can score any model against the same truth.

import { createHash } from 'node:crypto';
import type { Connection } from '../data/db';
import { remoteModes } from '../domain/vocabulary';
import { ENRICH_PROMPT_VERSION } from '../ai/enrich-job';
import { appliedModel } from './enrich';

export const SAMPLE_SIZE = 20;
export const valueFields = ['is_it', 'role_family', 'entry_level', 'experience_min_years', 'education_level', 'remote'] as const;
export type ValueField = typeof valueFields[number];
/** The source gives no value for the others, so only these are scored for it. */
export const sourceValueFields: readonly ValueField[] = ['is_it', 'role_family', 'entry_level'];
export const listFields = ['skills', 'soft_skills', 'languages'] as const;
export type ListField = typeof listFields[number];
export type Subject = 'ai' | 'source';
export type Verdict = 'right' | 'wrong' | 'missed';

const strata = [
  { id: 'it-conflict', label: 'IT status: source and AI disagree', quota: 3,
    sql: "EXISTS (SELECT 1 FROM radar_job_fields f WHERE f.job_id = j.id AND f.field = 'is_it' AND f.status = 'conflict')" },
  { id: 'family-conflict', label: 'Role family: source and AI disagree', quota: 3,
    sql: "EXISTS (SELECT 1 FROM radar_job_fields f WHERE f.job_id = j.id AND f.field = 'role_family' AND f.status = 'conflict')" },
  { id: 'entry-disputed', label: 'Entry level disputed', quota: 2,
    sql: `(EXISTS (SELECT 1 FROM radar_job_fields f WHERE f.job_id = j.id AND f.field = 'entry_level' AND f.status = 'conflict')
       OR EXISTS (SELECT 1 FROM radar_issues i WHERE i.job_id = j.id AND i.kind = 'consistency' AND i.status = 'open'))` },
  { id: 'not-german', label: 'Not in German', quota: 3, sql: "j.posting_language IN ('fr', 'it', 'en')" },
  { id: 'junior', label: 'Junior sample', quota: 4, sql: "j.sample IN ('junior', 'both')" },
  { id: 'general', label: 'General sample', quota: 5, sql: 'true' },
] as const;

export type SampleEntry = { job_id: string; stratum: string; title: string; company: string; posting_language: string | null; reviewed: boolean };

/**
 * The postings to check: those already checked stay, whatever happened to them since; the rest is filled stratum
 * by stratum, in a fixed order (md5 of the id), from postings that the applied model answered and that are
 * neither deleted nor duplicates.
 */
export async function reviewSample(db: Connection, reviewer?: string): Promise<{ model: string | null; entries: SampleEntry[] }> {
  const model = await appliedModel(db);
  if (!model) return { model, entries: [] };
  const eligible = `NOT j.deleted AND j.duplicate_of IS NULL
    AND EXISTS (SELECT 1 FROM radar_enrichments e WHERE e.text_hash = j.text_hash AND e.model = $1 AND e.prompt_version = $2 AND e.valid)`;
  const rows = (await db.query<Record<string, unknown> & { id: string; title: string; company: string; posting_language: string | null; reviewed: boolean; checked: boolean; eligible: boolean }>(
    `SELECT j.id, j.title, c.name AS company, j.posting_language, ${eligible} AS eligible,
       EXISTS (SELECT 1 FROM radar_spot_checks s WHERE s.job_id = j.id) AS checked,
       EXISTS (SELECT 1 FROM radar_spot_checks s WHERE s.job_id = j.id AND s.reviewer = $3) AS reviewed,
       ${strata.map(stratum => `${stratum.sql} AS "${stratum.id}"`).join(', ')}
     FROM radar_jobs j JOIN radar_companies c ON c.id = j.company_id
     WHERE ((${eligible}) OR EXISTS (SELECT 1 FROM radar_spot_checks s WHERE s.job_id = j.id))
     ORDER BY md5(j.id)`, [model, ENRICH_PROMPT_VERSION, reviewer ?? ''])).rows;
  const stratumOf = (row: Record<string, unknown>) => strata.find(stratum => row[stratum.id] === true)!;
  const chosen = new Map<string, typeof strata[number]>();
  for (const row of rows) if (row.checked) chosen.set(row.id, stratumOf(row));
  for (const stratum of strata) {
    let taken = [...chosen.values()].filter(value => value === stratum).length;
    for (const row of rows) {
      if (taken >= stratum.quota || chosen.size >= SAMPLE_SIZE) break;
      if (row.eligible && !chosen.has(row.id) && row[stratum.id] === true) { chosen.set(row.id, stratum); taken++; }
    }
  }
  // Too few postings in some stratum: fill up from the general order.
  for (const row of rows) {
    if (chosen.size >= SAMPLE_SIZE) break;
    if (row.eligible && !chosen.has(row.id)) chosen.set(row.id, stratumOf(row));
  }
  const order = (id: string) => strata.indexOf(chosen.get(id)!);
  return {
    model,
    entries: rows.filter(row => chosen.has(row.id)).sort((a, b) => order(a.id) - order(b.id))
      .map(row => ({ job_id: row.id, stratum: chosen.get(row.id)!.label, title: row.title, company: row.company, posting_language: row.posting_language, reviewed: row.reviewed })),
  };
}

export type ListItem = { id: string; label: string; ai: { requirement: string; evidence: string | null; min_level?: string | null } | null; source: { evidence: string | null; min_level?: string | null } | null };
export type ReviewPosting = {
  id: string; title: string; company: string; url: string | null; sample: string | null; posting_language: string | null; text: string;
  fields: Record<ValueField, { source: unknown; ai: unknown; evidence: string | null; resolved: unknown }>;
  lists: Record<ListField, ListItem[]>;
  /** What this reviewer said before: the correct values and the items marked wrong. */
  previous: { values: Partial<Record<ValueField, unknown>>; wrong: string[] } | null;
};

export async function reviewPosting(db: Connection, jobId: string, reviewer?: string): Promise<ReviewPosting | null> {
  const job = (await db.query<{ id: string; title: string; company: string; url: string | null; sample: string | null; posting_language: string | null; text_clean: string | null }>(
    `SELECT j.id, j.title, c.name AS company, j.url, j.sample, j.posting_language, j.text_clean
     FROM radar_jobs j JOIN radar_companies c ON c.id = j.company_id WHERE j.id = $1`, [jobId])).rows[0];
  if (!job) return null;
  const fieldRows = (await db.query<{ field: ValueField; source_value: unknown; ai_value: unknown; ai_evidence: string | null; resolved_value: unknown }>(
    'SELECT field, source_value, ai_value, ai_evidence, resolved_value FROM radar_job_fields WHERE job_id = $1 AND field = ANY($2::text[])', [jobId, valueFields])).rows;
  const fields = Object.fromEntries(valueFields.map(field => {
    const row = fieldRows.find(candidate => candidate.field === field);
    return [field, { source: row?.source_value ?? null, ai: row?.ai_value ?? null, evidence: row?.ai_evidence ?? null, resolved: row?.resolved_value ?? null }];
  })) as ReviewPosting['fields'];
  const lists: ReviewPosting['lists'] = { skills: [], soft_skills: [], languages: [] };
  const add = (field: ListField, id: string, label: string, origin: string, value: NonNullable<ListItem['ai']>) => {
    let item = lists[field].find(candidate => candidate.id === id);
    if (!item) lists[field].push(item = { id, label, ai: null, source: null });
    if (origin === 'ai') item.ai = value;
    else item.source = { evidence: value.evidence, min_level: value.min_level };
  };
  for (const row of (await db.query<{ skill_id: string; label_en: string; kind: string; origin: string; requirement: string; evidence: string | null }>(
    `SELECT s.skill_id, k.label_en, k.kind, s.origin, s.requirement, s.evidence FROM radar_job_skills s JOIN radar_skills k ON k.id = s.skill_id
     WHERE s.job_id = $1 AND s.origin IN ('ai', 'source') ORDER BY k.label_en`, [jobId])).rows) {
    // Skills of kind language are spoken languages, which the languages list covers; the AI never names them as tools.
    if (row.kind === 'soft') add('soft_skills', row.skill_id, row.label_en, row.origin, { requirement: row.requirement, evidence: row.evidence });
    else if (row.kind === 'hard' || row.kind === 'other') add('skills', row.skill_id, row.label_en, row.origin, { requirement: row.requirement, evidence: row.evidence });
  }
  for (const row of (await db.query<{ language: string; label_en: string; origin: string; min_level: string | null; requirement: string; evidence: string | null }>(
    `SELECT l.language, n.label_en, l.origin, l.min_level, l.requirement, l.evidence FROM radar_job_languages l JOIN radar_languages n ON n.code = l.language
     WHERE l.job_id = $1 AND l.origin IN ('ai', 'source') ORDER BY n.label_en`, [jobId])).rows) {
    add('languages', row.language, row.label_en, row.origin, { requirement: row.requirement, evidence: row.evidence, min_level: row.min_level });
  }
  const checks = reviewer ? (await db.query<{ field: string; item: string; verdict: Verdict }>(
    'SELECT field, item, verdict FROM radar_spot_checks WHERE job_id = $1 AND reviewer = $2', [jobId, reviewer])).rows : [];
  const previous = checks.length ? {
    values: Object.fromEntries(checks.filter(check => (valueFields as readonly string[]).includes(check.field)).map(check => [check.field, JSON.parse(check.item)])),
    wrong: [...new Set(checks.filter(check => check.verdict === 'wrong' && (listFields as readonly string[]).includes(check.field)).map(check => `${check.field}:${check.item}`))],
  } : null;
  return { id: job.id, title: job.title, company: job.company, url: job.url, sample: job.sample, posting_language: job.posting_language, text: job.text_clean ?? '', fields, lists, previous };
}

/** What the reviewer saw: the AI and source values and items. A save is refused when they changed in between. */
export function reviewVersion(posting: ReviewPosting) {
  const seen = {
    fields: valueFields.map(field => [field, posting.fields[field].source, posting.fields[field].ai]),
    lists: listFields.map(field => posting.lists[field].map(item => [item.id, item.ai !== null, item.source !== null])),
  };
  return createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 16);
}

/** How a posting came to be checked; only `random` makes the score (lib/pipeline/check.ts). */
export type CheckMode = 'stratified' | 'random' | 'doubtful' | 'search';

export type ReviewInput = { values: Partial<Record<ValueField, unknown>>; wrong: string[]; version?: string };

/** Checks the reviewer's correct values against the allowed ones. */
export async function readReviewForm(db: Connection, form: Map<string, string[]>): Promise<ReviewInput> {
  const one = (name: string) => form.get(name)?.[0]?.trim() ?? '';
  const families = new Set((await db.query<{ id: string }>('SELECT id FROM radar_role_family_catalog')).rows.map(row => row.id));
  const education = new Set((await db.query<{ id: string }>('SELECT id FROM radar_education_levels')).rows.map(row => row.id));
  const values: ReviewInput['values'] = {};
  const set = (field: ValueField, raw: string, parse: (raw: string) => unknown) => {
    if (!raw) throw new Error(`Not a valid value for ${field}: every value field needs an answer`);
    const value = parse(raw);
    if (value === undefined) throw new Error(`Not a valid value for ${field}: ${raw}`);
    values[field] = value;
  };
  set('is_it', one('is_it'), raw => ({ true: true, false: false } as Record<string, boolean>)[raw]);
  set('role_family', one('role_family'), raw => (families.has(raw) ? raw : undefined));
  set('entry_level', one('entry_level'), raw => ({ true: true, false: false, null: null } as Record<string, boolean | null>)[raw]);
  set('experience_min_years', one('experience_min_years'), raw => {
    if (raw === '-') return null;
    const years = Number(raw.replace(',', '.'));
    return Number.isFinite(years) && years >= 0 && years <= 25 ? years : undefined;
  });
  set('education_level', one('education_level'), raw => (raw === 'null' ? null : education.has(raw) ? raw : undefined));
  set('remote', one('remote'), raw => (raw === 'null' ? null : (remoteModes as readonly string[]).includes(raw) ? raw : undefined));
  return { values, wrong: form.get('wrong') ?? [], version: one('version') || undefined };
}

export type SpotCheckRow = { field: string; item: string; subject: Subject; verdict: Verdict };

/** Turns the reviewer's answers into verdicts for the AI and source values the posting has now. */
export function spotCheckRows(posting: ReviewPosting, input: ReviewInput, hasAi: boolean): SpotCheckRow[] {
  const rows: SpotCheckRow[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const field of valueFields) {
    if (!(field in input.values)) continue;
    const truth = input.values[field] ?? null;
    const subjects: Subject[] = [...(hasAi ? ['ai' as const] : []), ...(sourceValueFields.includes(field) ? ['source' as const] : [])];
    for (const subject of subjects) {
      const given = posting.fields[field][subject] ?? null;
      const verdict: Verdict = same(given, truth) ? 'right' : given === null ? 'missed' : 'wrong';
      rows.push({ field, item: JSON.stringify(truth), subject, verdict });
    }
  }
  const wrong = new Set(input.wrong);
  for (const field of listFields) {
    for (const item of posting.lists[field]) {
      const isRight = !wrong.has(`${field}:${item.id}`);
      for (const subject of ['ai', 'source'] as const) {
        if (subject === 'ai' && !hasAi) continue;
        if (item[subject]) rows.push({ field, item: item.id, subject, verdict: isRight ? 'right' : 'wrong' });
        else if (isRight) rows.push({ field, item: item.id, subject, verdict: 'missed' });
      }
    }
  }
  return rows;
}

/** Replaces this reviewer's verdicts for the posting. A posting checked before stays in the sample it was chosen for. */
export async function saveReview(db: Connection, jobId: string, reviewer: string, input: ReviewInput, mode: CheckMode = 'stratified') {
  const posting = await reviewPosting(db, jobId);
  if (!posting) throw new Error('Unknown posting.');
  if (input.version !== undefined && input.version !== reviewVersion(posting)) {
    throw new Error('The posting changed since you opened it (AI answers applied again?): check it once more.');
  }
  const model = await appliedModel(db);
  const hasAi = Boolean(model) && (await db.query(
    `SELECT 1 FROM radar_enrichments e JOIN radar_jobs j ON j.text_hash = e.text_hash
     WHERE j.id = $1 AND e.model = $2 AND e.prompt_version = $3 AND e.valid`, [jobId, model, ENRICH_PROMPT_VERSION])).rows.length > 0;
  const rows = spotCheckRows(posting, input, hasAi);
  await db.transaction(async tx => {
    const before = (await tx.query<{ mode: CheckMode }>('SELECT mode FROM radar_spot_checks WHERE job_id = $1 AND reviewer = $2 LIMIT 1', [jobId, reviewer])).rows[0]?.mode;
    await tx.query('DELETE FROM radar_spot_checks WHERE job_id = $1 AND reviewer = $2', [jobId, reviewer]);
    if (rows.length) {
      await tx.query(
        `INSERT INTO radar_spot_checks(job_id, field, item, subject, verdict, reviewer, mode)
         SELECT $1, field, item, subject, verdict, $2, $4 FROM jsonb_to_recordset($3::jsonb) AS t(field text, item text, subject text, verdict text)`,
        [jobId, reviewer, JSON.stringify(rows), before ?? mode]);
    }
  });
  return rows.length;
}

export type Segment = { text: string; ai: boolean; source: boolean };

/**
 * Splits a posting text into segments marked where an AI quote or a source phrase occurs. Quotes match word by
 * word, ignoring case and the punctuation and spacing between words.
 */
export function highlight(text: string, quotes: { quote: string | null; source: Subject }[]): Segment[] {
  const marks = new Uint8Array(text.length);
  for (const { quote, source } of quotes) {
    const words = quote?.match(/[\p{L}\p{N}+#]+/gu);
    if (!words?.length) continue;
    // Whole words only, so that a quote "R" does not mark every r.
    const body = words.map(word => word.replace(/\+/g, '\\+')).join('[^\\p{L}\\p{N}]+');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
    for (const match of text.matchAll(pattern)) {
      for (let index = match.index; index < match.index + match[0].length; index++) marks[index] |= source === 'ai' ? 1 : 2;
    }
  }
  const segments: Segment[] = [];
  for (let start = 0; start < text.length;) {
    let end = start + 1;
    while (end < text.length && marks[end] === marks[start]) end++;
    segments.push({ text: text.slice(start, end), ai: (marks[start] & 1) > 0, source: (marks[start] & 2) > 0 });
    start = end;
  }
  return segments;
}
