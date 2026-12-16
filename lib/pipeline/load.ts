// x28 ingest (plan step 4, docs/data-model.md §3–7): raw layer → adapter → intake gate (lib/pipeline/intake.ts) → PII
// stripping → rules → the x28 layer of the star schema, as one pipeline run with a report. Only what passes the gate is
// stored as a job; the rest leaves a short record in radar_job_links. Re-running a file creates no duplicates:
// raw records are keyed by payload hash, jobs and companies by id, and x28 bridge rows are replaced.

import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { Connection } from '../data/db';
import type { CompanyAgencyReason } from '../domain/vocabulary';
import { resolvedFields } from '../domain/vocabulary';
import { funnel, gate, writeLinks, type Decision, type GateJob } from './intake';
import { stripPii } from './pii';
import { applyResolution, OTHER_IT, readFamilies } from './resolve';
import { companyAgencyReason, jobAgencyReason, type AgencyLists } from './rules/agency';
import { findDuplicates } from './rules/duplicates';
import { readEntryTerms } from './rules/entry-level';
import { readTitleRules } from './rules/it-titles';
import { qualityFlags, zurichDate } from './rules/flags';
import { jobLocations } from './rules/locations';
import { activeRun, finishRun, startRun } from './runs';
import { bulkInsert } from './sql';
import { jobSummary } from './status';
import { adaptX28, type X28Job, type X28Tag } from '../sources/x28/adapter';
import { projectX28Tags, strongerLevel } from '../sources/x28/project';

const SOURCE = 'x28';
const MAX_WARNINGS = 200;

/** JSON with sorted keys, so that the same payload always gives the same hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** One row per tag type and id: the first occurrence, except that a language keeps its highest level. */
export function distinctTags(tags: X28Tag[]) {
  const kept = new Map<string, X28Tag>();
  for (const tag of tags) {
    const key = `${tag.type}|${tag.id}`;
    const known = kept.get(key);
    if (!known) kept.set(key, tag);
    else if (tag.type === 'LANGUAGE_SKILL') kept.set(key, { ...known, level: strongerLevel(known.level, tag.level) });
  }
  return [...kept.values()];
}

export type IngestOptions = {
  /** The file name, without its path, for the run record. */
  input: string;
  /** YYYY-MM-DD; by default the latest `updated` date in the file (Europe/Zurich). */
  asOf?: string;
  /** Where config/entry-level.csv lives; by default ./config. */
  configDirectory?: string;
};

/** The neutral shape the intake gate reads. */
const gateJob = (job: X28Job): GateJob => ({
  id: job.id, source: SOURCE, externalId: job.externalId, url: job.url, title: job.title, text: job.text, createdAt: job.createdAt,
  company: { name: job.company.name, uid: job.company.uid }, cantons: job.cantons,
});

type Posting = { job: X28Job; raw: unknown };

/** Adapts every record and runs the intake gate over them. Reads the database and writes nothing. */
async function prepare(db: Connection, records: unknown[], options: IngestOptions) {
  // Adapt every record; a repeated id keeps the most recently updated version.
  const warnings: string[] = [];
  const warn = (message: string) => { if (warnings.length < MAX_WARNINGS) warnings.push(message); };
  const invalid: string[] = [];
  const postings = new Map<string, Posting>();
  let repeated = 0;
  records.forEach((record, index) => {
    const adapted = adaptX28(record);
    if (!adapted.job) {
      invalid.push(`record ${index + 1}: ${adapted.errors.join(', ')}`);
      return;
    }
    for (const warning of adapted.warnings) warn(`${adapted.job.id}: ${warning}`);
    const known = postings.get(adapted.job.id);
    if (known) {
      repeated++;
      if ((adapted.job.updatedAt ?? '') < (known.job.updatedAt ?? '')) return;
    }
    postings.set(adapted.job.id, { job: adapted.job, raw: record });
  });
  for (const message of invalid) warn(`skipped ${message}`);
  if (!postings.size) throw new Error(`No valid x28 postings in ${options.input} (${records.length} records, ${invalid.length} invalid).`);

  const latest = [...postings.values()].map(({ job }) => job.updatedAt ?? job.createdAt).sort().at(-1)!;
  const asOf = options.asOf ?? zurichDate(latest);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf))) throw new Error(`Invalid as-of date "${asOf}"; use YYYY-MM-DD.`);
  const entry = await readEntryTerms(options.configDirectory);
  const decisions = await gate(db, SOURCE, [...postings.values()].map(({ job }) => gateJob(job)), await readTitleRules(options.configDirectory));
  const intake = funnel(decisions, records.length, invalid.length, repeated);
  return { postings: [...postings.values()], decisions, intake, asOf, entry, warnings, warn, invalid, repeated };
}

const INTAKE_STORED = ['seen', 'new', 'to_check'];

/** What a load would do, without doing it: the funnel and a sample of what the gate turned away. */
export async function previewX28(db: Connection, records: unknown[], options: IngestOptions) {
  const { decisions, intake, asOf, warnings } = await prepare(db, records, options);
  const sample = (outcome: Decision['outcome']) => decisions.filter(decision => decision.outcome === outcome).slice(0, 10)
    .map(decision => ({ id: decision.job.id, title: decision.job.title, reason: decision.reason, twin: decision.twin }));
  return { report: { as_of: asOf, ...intake, not_it_sample: sample('not_it'), linked_sample: sample('linked'), to_check_sample: sample('to_check') }, warnings };
}

export async function ingestX28(db: Connection, records: unknown[], options: IngestOptions) {
  const reference = (await db.query<{ cantons: number; families: number }>(
    `SELECT (SELECT count(*)::int FROM radar_cantons) AS cantons,
            (SELECT count(*)::int FROM radar_role_family_catalog WHERE id IN ('rf:other-it', 'rf:non-it')) AS families`)).rows[0];
  if (!reference.cantons || reference.families < 2) throw new Error('Reference data is missing: run `npm run taxonomy -- sync catalogues` first.');
  if (await activeRun(db, 'ingest', SOURCE)) throw new Error('An x28 ingest is already running.');
  const { postings, decisions, intake, asOf, entry, warnings, warn, invalid, repeated } = await prepare(db, records, options);

  const runId = await startRun(db, 'ingest', SOURCE, basename(options.input), asOf);
  try {
    const stored = new Set(decisions.filter(decision => INTAKE_STORED.includes(decision.outcome)).map(decision => decision.job.id));
    const stats = await db.transaction(async tx => {
      const loaded = await load(tx, runId, postings.filter(({ job }) => stored.has(job.id)), postings, asOf, entry, warn);
      await writeLinks(tx, SOURCE, runId, asOf, decisions);
      return loaded;
    });
    const report = {
      as_of: asOf,
      records: records.length,
      invalid: invalid.length,
      repeated_ids: repeated,
      intake,
      ...stats,
      summary: { ...await jobSummary(db, SOURCE), as_of: stats.flags_as_of },
    };
    await finishRun(db, runId, 'ok', report, warnings);
    return { runId, report, warnings };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [...warnings, error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}

/**
 * Re-applies the tag map and the resolve rules to every x28 job, in one transaction: after new mappings
 * (step 5) occupations, families, IT status and skills follow without a new ingest.
 */
export async function reprojectX28(db: Connection, configDirectory?: string) {
  const ids = (await db.query<{ id: string }>('SELECT id FROM radar_jobs WHERE source = $1', [SOURCE])).rows.map(row => row.id);
  const entry = await readEntryTerms(configDirectory);
  return db.transaction(async tx => {
    const projection = await projectX28Tags(tx, ids);
    const resolution = await applyResolution(tx, ids, { families: await readFamilies(tx), entry });
    return { jobs: ids.length, x28_skills: projection.skills, jobs_with_mapped_occupation: projection.withOccupation, issues_opened_or_kept: resolution.issues };
  });
}

/** Stores the postings that passed the gate; the raw layer keeps every valid record, so that a rejection can be judged again. */
async function load(db: Connection, runId: string, postings: Posting[], everyPosting: Posting[], asOf: string,
  entry: Awaited<ReturnType<typeof readEntryTerms>>, warn: (message: string) => void) {
  const jobs = postings.map(posting => posting.job);
  const ids = jobs.map(job => job.id);

  // Raw layer: one row per distinct payload, so an unchanged posting adds nothing.
  const existing = new Set((await db.query<{ key: string }>(
    "SELECT external_id || '|' || payload_hash AS key FROM radar_raw_records WHERE source = $1 AND external_id = ANY($2::text[])",
    [SOURCE, everyPosting.map(({ job }) => job.externalId)])).rows.map(row => row.key));
  const raws = everyPosting.map(({ job, raw }) => ({ source: SOURCE, external_id: job.externalId, payload_hash: sha256(canonicalJson(raw)), run_id: runId, payload: raw }))
    .filter(row => !existing.has(`${row.external_id}|${row.payload_hash}`));
  await bulkInsert(db, 'radar_raw_records',
    [['source', 'text'], ['external_id', 'text'], ['payload_hash', 'text'], ['run_id', 'text'], ['payload', 'jsonb']],
    raws, { conflict: ['source', 'external_id', 'payload_hash'], update: [], batchSize: 200 });

  // Companies: the version from the most recently updated posting wins.
  const lists: AgencyLists = {
    names: (await db.query<{ name_norm: string }>('SELECT name_norm FROM radar_agencies')).rows.map(row => row.name_norm),
    phrases: (await db.query<{ phrase_norm: string }>('SELECT phrase_norm FROM radar_agency_phrases')).rows.map(row => row.phrase_norm),
  };
  const industries = new Map((await db.query<{ tag_id: string; concept_id: string }>(
    "SELECT tag_id, concept_id FROM radar_source_tag_map WHERE source = $1 AND tag_type = 'INDUSTRY' AND concept_id IS NOT NULL",
    [SOURCE])).rows.map(row => [row.tag_id, row.concept_id]));
  const companies = new Map<string, X28Job>();
  for (const job of jobs) {
    const known = companies.get(job.company.id);
    if (!known || (job.updatedAt ?? '') >= (known.updatedAt ?? '')) companies.set(job.company.id, job);
  }
  const companyReasons = new Map<string, CompanyAgencyReason | null>();
  const unmappedIndustries = new Set<string>();
  const companyRows = [...companies.values()].map(({ company }) => {
    const reason = companyAgencyReason(company, lists);
    companyReasons.set(company.id, reason);
    const sections = [...new Set(company.industryIds.flatMap(id => {
      const section = industries.get(id);
      if (!section) unmappedIndustries.add(id);
      return section ? [section] : [];
    }))];
    return {
      id: company.id, source: SOURCE, source_company_id: company.sourceId, uid: company.uid, name: company.name,
      is_agency: reason !== null, agency_reason: reason, size_class: company.sizeClass,
      industry_code: sections[0] ?? null, industries: sections, market: company.market,
    };
  });
  if (unmappedIndustries.size) warn(`x28 industries without a NOGA section: ${[...unmappedIndustries].join(', ')}`);
  await bulkInsert(db, 'radar_companies',
    [['id', 'text'], ['source', 'text'], ['source_company_id', 'text'], ['uid', 'text'], ['name', 'text'], ['is_agency', 'boolean'],
      ['agency_reason', 'text'], ['size_class', 'text'], ['industry_code', 'text'], ['industries', 'text[]'], ['market', 'text']],
    companyRows, { conflict: ['id'] });

  // Jobs. An older version of a posting never overwrites a newer one; seen dates are updated either way.
  const pii = { texts_with_email: 0, texts_with_phone: 0, emails: 0, phones: 0 };
  const jobRows = jobs.map(job => {
    const clean = stripPii(job.text);
    pii.emails += clean.emails;
    pii.phones += clean.phones;
    if (clean.emails) pii.texts_with_email++;
    if (clean.phones) pii.texts_with_phone++;
    const text = clean.text.trim() ? clean.text : null;
    const reason = jobAgencyReason(companyReasons.get(job.company.id) ?? null, text ?? '', lists);
    return {
      id: job.id, source: SOURCE, external_id: job.externalId, url: job.url, title: job.title, sample: job.sample,
      created_at: job.createdAt, updated_at: job.updatedAt, closed_at: job.closedAt, first_seen: asOf, last_seen: asOf, deleted: job.deleted,
      company_id: job.company.id, workload_min: job.workloadMin, workload_max: job.workloadMax,
      via_agency: reason !== null, agency_reason: reason, text_clean: text, text_hash: text ? sha256(text) : null,
      run_id: runId, role_family_id: OTHER_IT, is_it: true,
    };
  });
  const applied = new Map<string, boolean>();
  for (let start = 0; start < jobRows.length; start += 500) {
    const { rows } = await db.query<{ id: string; inserted: boolean }>(
      `INSERT INTO radar_jobs(id, source, external_id, url, title, sample, created_at, updated_at, closed_at, first_seen, last_seen, deleted,
         company_id, workload_min, workload_max, via_agency, agency_reason, text_clean, text_hash, run_id, role_family_id, is_it)
       SELECT id, source, external_id, url, title, sample, created_at, updated_at, closed_at, first_seen, last_seen, deleted,
         company_id, workload_min, workload_max, via_agency, agency_reason, text_clean, text_hash, run_id, role_family_id, is_it
       FROM jsonb_to_recordset($1::jsonb) AS t(id text, source text, external_id text, url text, title text, sample text,
         created_at timestamptz, updated_at timestamptz, closed_at timestamptz, first_seen date, last_seen date, deleted boolean, company_id text,
         workload_min smallint, workload_max smallint, via_agency boolean, agency_reason text, text_clean text, text_hash text,
         run_id text, role_family_id text, is_it boolean)
       ON CONFLICT (id) DO UPDATE SET url = excluded.url, title = excluded.title, sample = excluded.sample,
         created_at = excluded.created_at, updated_at = excluded.updated_at, closed_at = excluded.closed_at, deleted = excluded.deleted,
         company_id = excluded.company_id, workload_min = excluded.workload_min, workload_max = excluded.workload_max,
         via_agency = excluded.via_agency, agency_reason = excluded.agency_reason, text_clean = excluded.text_clean,
         text_hash = excluded.text_hash, run_id = excluded.run_id
       WHERE radar_jobs.updated_at IS NULL OR excluded.updated_at IS NULL OR excluded.updated_at >= radar_jobs.updated_at
       RETURNING id, (xmax = 0) AS inserted`, [JSON.stringify(jobRows.slice(start, start + 500))]);
    for (const row of rows) applied.set(row.id, row.inserted);
  }
  await db.query(
    'UPDATE radar_jobs SET first_seen = LEAST(first_seen, $2::date), last_seen = GREATEST(last_seen, $2::date) WHERE id = ANY($1::text[])',
    [ids, asOf]);
  const appliedIds = [...applied.keys()];
  const appliedJobs = jobs.filter(job => applied.has(job.id));

  // x28 bridge rows of the applied jobs are replaced: locations and tags.
  const cantons = new Set((await db.query<{ code: string }>('SELECT code FROM radar_cantons')).rows.map(row => row.code));
  await db.query('DELETE FROM radar_job_locations WHERE job_id = ANY($1::text[])', [appliedIds]);
  const unknownCantons = new Set<string>();
  await bulkInsert(db, 'radar_job_locations', [['job_id', 'text'], ['canton', 'text'], ['n_locations', 'smallint'], ['is_primary', 'boolean']],
    appliedJobs.flatMap(job => {
      const { rows, unknown } = jobLocations(job.cantons, cantons);
      unknown.forEach(code => unknownCantons.add(code));
      return rows.map(row => ({ job_id: job.id, ...row }));
    }));
  if (unknownCantons.size) warn(`unknown canton codes ignored: ${[...unknownCantons].join(', ')}`);

  await db.query('DELETE FROM radar_job_tags WHERE job_id = ANY($1::text[])', [appliedIds]);
  const tagRows = appliedJobs.flatMap(job => distinctTags(job.tags).map(tag => ({
    job_id: job.id, tag_type: tag.type, tag_id: tag.id, label: tag.name, phrase: tag.phrase, level: tag.level, position: tag.position,
  })));
  await bulkInsert(db, 'radar_job_tags',
    [['job_id', 'text'], ['tag_type', 'text'], ['tag_id', 'text'], ['label', 'text'], ['phrase', 'text'], ['level', 'text'], ['position', 'smallint']],
    tagRows, { batchSize: 2000 });
  const tags: Record<string, { occurrences: number; distinct: number }> = {};
  for (const type of new Set(tagRows.map(row => row.tag_type))) {
    const rows = tagRows.filter(row => row.tag_type === type);
    tags[type] = { occurrences: rows.length, distinct: new Set(rows.map(row => row.tag_id)).size };
  }

  // x28 values of the scalar fields; AI and manual values stay untouched.
  await bulkInsert(db, 'radar_job_fields', [['job_id', 'text'], ['field', 'text'], ['source_value', 'jsonb']],
    appliedJobs.flatMap(job => [
      { job_id: job.id, field: 'posting_language', source_value: job.language },
      { job_id: job.id, field: 'entry_level', source_value: job.junior },
      { job_id: job.id, field: 'seniority', source_value: job.level },
    ]), { conflict: ['job_id', 'field'] });
  await bulkInsert(db, 'radar_job_fields', [['job_id', 'text'], ['field', 'text']],
    appliedJobs.flatMap(job => resolvedFields.map(field => ({ job_id: job.id, field }))), { conflict: ['job_id', 'field'], update: [] });

  const projection = await projectX28Tags(db, appliedIds);
  if (projection.unknownLanguages.length) warn(`x28 language codes not in config/languages.csv: ${projection.unknownLanguages.join(', ')}`);
  const resolution = await applyResolution(db, appliedIds, { families: await readFamilies(db), entry });

  // Rules over the whole source: duplicates, then quality flags at the latest as-of date.
  const all = (await db.query<{ id: string; title: string; company_id: string; created_at: Date; duplicate_of: string | null;
    posting_language: string | null; quality_flags: string[]; cantons: number }>(
    `SELECT j.id, j.title, j.company_id, j.created_at, j.duplicate_of, j.posting_language, j.quality_flags,
       (SELECT count(*)::int FROM radar_job_locations l WHERE l.job_id = j.id) AS cantons
     FROM radar_jobs j WHERE j.source = $1`, [SOURCE])).rows;
  const duplicates = findDuplicates(all);
  const previousAsOf = (await db.query<{ as_of: string | null }>(
    "SELECT max(as_of) AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND source = $1 AND status = 'ok'", [SOURCE])).rows[0].as_of;
  const flagDate = previousAsOf && previousAsOf > asOf ? previousAsOf : asOf;
  const changes = all.flatMap(job => {
    const duplicate_of = duplicates.get(job.id) ?? null;
    const quality_flags = qualityFlags({ createdAt: job.created_at, cantons: job.cantons, postingLanguage: job.posting_language }, flagDate);
    return duplicate_of === job.duplicate_of && quality_flags.join() === job.quality_flags.join() ? [] : [{ id: job.id, duplicate_of, quality_flags }];
  });
  for (let start = 0; start < changes.length; start += 1000) {
    await db.query(
      `UPDATE radar_jobs j SET duplicate_of = t.duplicate_of, quality_flags = t.quality_flags
       FROM jsonb_to_recordset($1::jsonb) AS t(id text, duplicate_of text, quality_flags text[]) WHERE j.id = t.id`,
      [JSON.stringify(changes.slice(start, start + 1000))]);
  }

  const inserted = [...applied.values()].filter(Boolean).length;
  return {
    jobs: { loaded: jobs.length, new: inserted, updated: applied.size - inserted, skipped_older: jobs.length - applied.size },
    raw: { new: raws.length, unchanged: everyPosting.length - raws.length },
    companies: companyRows.length,
    pii,
    tags,
    x28_skills: projection.skills,
    x28_languages: projection.languages,
    jobs_with_mapped_occupation: projection.withOccupation,
    issues_opened_or_kept: resolution.issues,
    flags_as_of: flagDate,
  };
}
