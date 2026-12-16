// The loader for every source that hands over the neutral shape (lib/sources/canonical.ts), the CSV files first:
// raw layer → intake gate → PII stripping → rules → the star schema, as one pipeline run with a report. It is the
// counterpart of lib/pipeline/load.ts, which keeps the x28 tags. Re-running a file creates no duplicates.

import { basename } from 'node:path';
import type { Connection } from '../data/db';
import type { CompanyAgencyReason } from '../domain/vocabulary';
import { resolvedFields, seniorityGroupOf } from '../domain/vocabulary';
import type { Adapted, CanonicalJob } from '../sources/canonical';
import { funnel, gate, SAME_TEXT, textSimilarity, writeLinks, type Decision, type GateJob } from './intake';
import { applyMarks } from './marks';
import { canonicalJson, sha256 } from './load';
import { stripPii } from './pii';
import { applyResolution, OTHER_IT, readFamilies } from './resolve';
import { companyAgencyReason, jobAgencyReason, type AgencyLists } from './rules/agency';
import { findDuplicates, findSameOpenings } from './rules/duplicates';
import { readEntryTerms } from './rules/entry-level';
import { qualityFlags, zurichDate } from './rules/flags';
import { readTitleRules } from './rules/it-titles';
import { jobLocations } from './rules/locations';
import { activeRun, finishRun, startRun } from './runs';
import { bulkInsert } from './sql';
import { jobSummary } from './status';

const MAX_WARNINGS = 200;

export type SourceProfile = {
  name: string;
  kind?: 'file' | 'api';
  /** True when the source holds IT postings only: a posting with no other signal counts as IT. */
  itOnly?: boolean;
  delimiter?: string | null;
  /** The CSV column matching, saved for the next file of the same provider. */
  mapping?: Record<string, string>;
};

export type GenericOptions = {
  /** The file name, without its path, for the run record. */
  input: string;
  /** YYYY-MM-DD; by default today (Europe/Zurich), the day the file was loaded. */
  asOf?: string;
  configDirectory?: string;
  /** Saved with the load, so that the source is known by name, and its CSV columns next time. */
  profile?: SourceProfile;
  /** True when the file holds only postings for beginners (a download that asked for them). */
  beginnersOnly?: boolean;
  /** Find repeats by employer, place and text instead of title and day (findSameOpenings). */
  openingDuplicates?: boolean;
};

type Entry = { job: CanonicalJob; raw: unknown };

const gateJob = (job: CanonicalJob): GateJob => ({
  id: job.id, source: job.source, externalId: job.externalId, url: job.url, title: job.title, text: job.text, createdAt: job.createdAt,
  company: { name: job.company.name, uid: job.company.uid }, cantons: job.cantons,
});

/** Keeps the latest version of a repeated id, and runs the intake gate over what is left. Reads the database and writes nothing. */
async function prepare(db: Connection, source: string, adapted: Adapted, options: GenericOptions) {
  const warnings: string[] = [];
  const warn = (message: string) => { if (warnings.length < MAX_WARNINGS) warnings.push(message); };
  for (const message of adapted.warnings) warn(message);
  for (const message of adapted.invalid) warn(`skipped ${message}`);
  const entries = new Map<string, Entry>();
  let repeated = 0;
  for (const entry of adapted.jobs) {
    const known = entries.get(entry.job.id);
    if (known) {
      repeated++;
      if ((entry.job.updatedAt ?? entry.job.createdAt) < (known.job.updatedAt ?? known.job.createdAt)) continue;
    }
    entries.set(entry.job.id, entry);
  }
  if (!entries.size) throw new Error(`No valid postings in ${options.input} (${adapted.records} records, ${adapted.invalid.length} unusable).`);
  const asOf = options.asOf ?? zurichDate(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf))) throw new Error(`Invalid as-of date "${asOf}"; use YYYY-MM-DD.`);
  const list = [...entries.values()];
  const decisions = await gate(db, source, list.map(({ job }) => gateJob(job)), await readTitleRules(options.configDirectory));
  const intake = funnel(decisions, adapted.records, adapted.invalid.length, repeated);
  return { entries: list, decisions, intake, asOf, warnings, warn, repeated };
}

/** What a load would do, without doing it: the funnel and a sample of what the gate turned away. */
export async function previewJobs(db: Connection, source: string, adapted: Adapted, options: GenericOptions) {
  const { decisions, intake, asOf, warnings } = await prepare(db, source, adapted, options);
  const sample = (outcome: Decision['outcome']) => decisions.filter(decision => decision.outcome === outcome).slice(0, 10)
    .map(decision => ({ id: decision.job.id, title: decision.job.title, reason: decision.reason, twin: decision.twin }));
  return { report: { as_of: asOf, ...intake, not_it_sample: sample('not_it'), linked_sample: sample('linked'), to_check_sample: sample('to_check') }, warnings };
}

const INTAKE_STORED = ['seen', 'new', 'to_check'];

export async function ingestJobs(db: Connection, source: string, adapted: Adapted, options: GenericOptions) {
  const reference = (await db.query<{ cantons: number; families: number }>(
    `SELECT (SELECT count(*)::int FROM radar_cantons) AS cantons,
            (SELECT count(*)::int FROM radar_role_family_catalog WHERE id IN ('rf:other-it', 'rf:non-it')) AS families`)).rows[0];
  if (!reference.cantons || reference.families < 2) throw new Error('Reference data is missing: run `npm run taxonomy -- sync catalogues` first.');
  if (await activeRun(db, 'ingest', source)) throw new Error(`A load of ${source} is already running.`);
  const { entries, decisions, intake, asOf, warn, warnings, repeated } = await prepare(db, source, adapted, options);
  const entry = await readEntryTerms(options.configDirectory);

  const runId = await startRun(db, 'ingest', source, basename(options.input), asOf);
  try {
    const stored = new Set(decisions.filter(decision => INTAKE_STORED.includes(decision.outcome)).map(decision => decision.job.id));
    const stats = await db.transaction(async tx => {
      if (options.profile) {
        await tx.query(
          `INSERT INTO radar_source_profiles(source, name, kind, it_only, delimiter, mapping) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
           ON CONFLICT (source) DO UPDATE SET name = excluded.name, kind = excluded.kind, it_only = excluded.it_only,
             delimiter = excluded.delimiter, mapping = excluded.mapping, updated_at = now()`,
          [source, options.profile.name, options.profile.kind ?? 'file', options.profile.itOnly ?? false, options.profile.delimiter ?? null, JSON.stringify(options.profile.mapping ?? {})]);
      }
      const loaded = await load(tx, source, runId, entries.filter(({ job }) => stored.has(job.id)), entries, asOf, entry, warn, options);
      await writeLinks(tx, source, runId, asOf, decisions);
      await applyMarks(tx);
      return loaded;
    });
    const report = {
      as_of: asOf, records: adapted.records, invalid: adapted.invalid.length, repeated_ids: repeated, intake, ...stats,
      summary: { ...await jobSummary(db, source), as_of: stats.flags_as_of },
    };
    await finishRun(db, runId, 'ok', report, warnings);
    return { runId, report, warnings };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [...warnings, error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}

async function load(db: Connection, source: string, runId: string, entries: Entry[], every: Entry[], asOf: string,
  entry: Awaited<ReturnType<typeof readEntryTerms>>, warn: (message: string) => void, options: GenericOptions) {
  const beginnersOnly = options.beginnersOnly ?? false;
  const jobs = entries.map(item => item.job);
  const ids = jobs.map(job => job.id);

  // Raw layer: every valid record, one row per distinct payload.
  const existing = new Set((await db.query<{ key: string }>(
    "SELECT external_id || '|' || payload_hash AS key FROM radar_raw_records WHERE source = $1 AND external_id = ANY($2::text[])",
    [source, every.map(({ job }) => job.externalId)])).rows.map(row => row.key));
  const raws = every.map(({ job, raw }) => ({ source, external_id: job.externalId, payload_hash: sha256(canonicalJson(raw)), run_id: runId, payload: raw }))
    .filter(row => !existing.has(`${row.external_id}|${row.payload_hash}`));
  await bulkInsert(db, 'radar_raw_records',
    [['source', 'text'], ['external_id', 'text'], ['payload_hash', 'text'], ['run_id', 'text'], ['payload', 'jsonb']],
    raws, { conflict: ['source', 'external_id', 'payload_hash'], update: [], batchSize: 200 });

  // Companies.
  const lists: AgencyLists = {
    names: (await db.query<{ name_norm: string }>('SELECT name_norm FROM radar_agencies')).rows.map(row => row.name_norm),
    phrases: (await db.query<{ phrase_norm: string }>('SELECT phrase_norm FROM radar_agency_phrases')).rows.map(row => row.phrase_norm),
  };
  const companies = new Map<string, CanonicalJob>();
  for (const job of jobs) {
    const known = companies.get(job.company.id);
    if (!known || (job.updatedAt ?? job.createdAt) >= (known.updatedAt ?? known.createdAt)) companies.set(job.company.id, job);
  }
  const companyReasons = new Map<string, CompanyAgencyReason | null>();
  const companyRows = [...companies.values()].map(({ company }) => {
    const reason = companyAgencyReason(company, lists);
    companyReasons.set(company.id, reason);
    return { id: company.id, source, source_company_id: company.sourceId, uid: company.uid, name: company.name, is_agency: reason !== null, agency_reason: reason };
  });
  await bulkInsert(db, 'radar_companies',
    [['id', 'text'], ['source', 'text'], ['source_company_id', 'text'], ['uid', 'text'], ['name', 'text'], ['is_agency', 'boolean'], ['agency_reason', 'text']],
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
      id: job.id, source, external_id: job.externalId, url: job.url, title: job.title, created_at: job.createdAt, updated_at: job.updatedAt, closed_at: job.closedAt,
      first_seen: asOf, last_seen: asOf, company_id: job.company.id, workload_min: job.workloadMin, workload_max: job.workloadMax,
      via_agency: reason !== null, agency_reason: reason, text_clean: text, text_hash: text ? sha256(text) : null, run_id: runId,
      date_estimated: job.dateEstimated ?? false,
    };
  });
  const applied = new Map<string, boolean>();
  for (let start = 0; start < jobRows.length; start += 500) {
    const { rows } = await db.query<{ id: string; inserted: boolean }>(
      `INSERT INTO radar_jobs(id, source, external_id, url, title, created_at, updated_at, closed_at, first_seen, last_seen, company_id, workload_min, workload_max,
         via_agency, agency_reason, text_clean, text_hash, run_id, role_family_id, is_it, beginners_only, date_estimated)
       SELECT id, source, external_id, url, title, created_at, updated_at, closed_at, first_seen, last_seen, company_id, workload_min, workload_max,
         via_agency, agency_reason, text_clean, text_hash, run_id, $2, true, $3, date_estimated
       FROM jsonb_to_recordset($1::jsonb) AS t(id text, source text, external_id text, url text, title text, created_at timestamptz, updated_at timestamptz,
         closed_at timestamptz, first_seen date, last_seen date, company_id text, workload_min smallint, workload_max smallint, via_agency boolean,
         agency_reason text, text_clean text, text_hash text, run_id text, date_estimated boolean)
       ON CONFLICT (id) DO UPDATE SET url = excluded.url, title = excluded.title, created_at = excluded.created_at, updated_at = excluded.updated_at,
         closed_at = excluded.closed_at, company_id = excluded.company_id, workload_min = excluded.workload_min, workload_max = excluded.workload_max,
         via_agency = excluded.via_agency, agency_reason = excluded.agency_reason, text_clean = excluded.text_clean, text_hash = excluded.text_hash, run_id = excluded.run_id,
         date_estimated = excluded.date_estimated
       WHERE radar_jobs.updated_at IS NULL OR excluded.updated_at IS NULL OR excluded.updated_at >= radar_jobs.updated_at
       RETURNING id, (xmax = 0) AS inserted`, [JSON.stringify(jobRows.slice(start, start + 500)), OTHER_IT, beginnersOnly]);
    for (const row of rows) applied.set(row.id, row.inserted);
  }
  // A job that a load for all levels has seen belongs to the wide sample, whatever brought it first.
  if (!beginnersOnly) await db.query('UPDATE radar_jobs SET beginners_only = false WHERE id = ANY($1::text[]) AND beginners_only', [ids]);
  await db.query(
    'UPDATE radar_jobs SET first_seen = LEAST(first_seen, $2::date), last_seen = GREATEST(last_seen, $2::date) WHERE id = ANY($1::text[])', [ids, asOf]);
  const appliedIds = [...applied.keys()];
  const appliedJobs = jobs.filter(job => applied.has(job.id));

  // Places.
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

  // The source's own values of the scalar fields; AI and manual values stay untouched.
  await bulkInsert(db, 'radar_job_fields', [['job_id', 'text'], ['field', 'text'], ['source_value', 'jsonb']],
    appliedJobs.flatMap(job => [
      { job_id: job.id, field: 'posting_language', source_value: job.language },
      { job_id: job.id, field: 'entry_level', source_value: job.level && seniorityGroupOf(job.level) === 'junior' ? true : null },
      { job_id: job.id, field: 'seniority', source_value: job.level },
    ]), { conflict: ['job_id', 'field'] });
  await bulkInsert(db, 'radar_job_fields', [['job_id', 'text'], ['field', 'text']],
    appliedJobs.flatMap(job => resolvedFields.map(field => ({ job_id: job.id, field }))), { conflict: ['job_id', 'field'], update: [] });
  const resolution = await applyResolution(db, appliedIds, { families: await readFamilies(db), entry });

  // Rules over the whole source: duplicates inside it, then quality flags at the as-of date.
  const all = (await db.query<{ id: string; title: string; company_id: string; created_at: Date; duplicate_of: string | null;
    posting_language: string | null; quality_flags: string[]; cantons: number; codes: string[] | null; text: string | null }>(
    `SELECT j.id, j.title, j.company_id, j.created_at, j.duplicate_of, j.posting_language, j.quality_flags,
       (SELECT count(*)::int FROM radar_job_locations l WHERE l.job_id = j.id) AS cantons,
       CASE WHEN $2 THEN (SELECT array_agg(l.canton) FROM radar_job_locations l WHERE l.job_id = j.id) END AS codes,
       CASE WHEN $2 THEN j.text_clean END AS text
     FROM radar_jobs j WHERE j.source = $1`, [source, options.openingDuplicates ?? false])).rows;
  const duplicates = options.openingDuplicates
    ? findSameOpenings(all.map(job => ({ ...job, cantons: job.codes ?? [] })), textSimilarity, SAME_TEXT)
    : findDuplicates(all);
  const previousAsOf = (await db.query<{ as_of: string | null }>(
    "SELECT max(as_of) AS as_of FROM radar_pipeline_runs WHERE kind = 'ingest' AND source = $1 AND status = 'ok'", [source])).rows[0].as_of;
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
    raw: { new: raws.length, unchanged: every.length - raws.length },
    companies: companyRows.length,
    pii,
    issues_opened_or_kept: resolution.issues,
    flags_as_of: flagDate,
  };
}
