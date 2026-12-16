// AI enrichment (plan §7, step 6). Every posting with text, from any source, is sent once per model and prompt version:
// radar_enrichments is the cache, keyed by text, so duplicates share an answer and re-runs cost nothing. An
// answer that fails a code check is retried once with the problems listed; what still fails is dropped and
// becomes an invalid_ai issue. Applying a model writes its answers as AI values (radar_job_fields, AI skill and
// language rows), recomputes inferred skills and resolves every job again. Other models can be enriched
// without being applied, to compare them (compareModels).

import type { Connection } from '../data/db';
import { askEnrichment, ENRICH_PROMPT_VERSION, type EnrichContext } from '../ai/enrich-job';
import { emptyUsage, addUsage, OpenRouterError, type OpenRouterClient, type Usage } from '../ai/openrouter';
import { verifyEnrichment, type Enrichment, type Reference } from '../ai/verify';
import type { Requirement } from '../domain/vocabulary';
import { readCatalogues } from '../taxonomy/catalogues';
import { stronger } from '../taxonomy/implications';
import { lookupMany } from '../taxonomy/lookup';
import { normalize } from '../taxonomy/normalize';
import { compactMatches, plainLabel } from './mapping';
import { applyResolution, readFamilies } from './resolve';
import { readEntryTerms } from './rules/entry-level';
import { activeRun, finishRun, startRun } from './runs';
import { bulkInsert } from './sql';
import { recomputeInferredSkills } from '../sources/x28/project';

// An enrichment covers the jobs of every source: the model reads the text, whatever its origin.
const RUN_SOURCE = 'all';

export async function enrichmentSetup(db: Connection, configDirectory?: string): Promise<{ context: EnrichContext; reference: Reference }> {
  const config = await readCatalogues(configDirectory);
  const context: EnrichContext = {
    families: [...config.roleFamilies].sort((a, b) => Number(a.sort) - Number(b.sort))
      .map(row => ({ id: `rf:${row.id}`, label: row.label_en, description: row.description })),
    softSkills: config.softSkills.map(row => ({ id: `soft:${row.id}`, label: row.label_en, label_de: row.label_de })),
    education: [...config.education].sort((a, b) => Number(a.rank) - Number(b.rank)).map(row => ({ id: row.id, label: row.label_en })),
  };
  const ids = async (sql: string) => new Set((await db.query<{ id: string }>(sql)).rows.map(row => row.id));
  const reference: Reference = {
    families: await readFamilies(db),
    softSkills: await ids("SELECT id FROM radar_skills WHERE id LIKE 'soft:%'"),
    education: await ids('SELECT id FROM radar_education_levels'),
    languages: await ids('SELECT code AS id FROM radar_languages'),
  };
  const unknown = context.families.filter(family => !reference.families.has(family.id)).map(family => family.id);
  if (unknown.length || !reference.softSkills.size) throw new Error('Reference data is missing or stale: run `npm run taxonomy -- sync catalogues` first.');
  return { context, reference };
}

/** What one text costs when nothing is known about the model yet (Haiku 5.5 cost about USD 0.0013 a text in the first runs). */
export const ASSUMED_COST_PER_TEXT = 0.0015;

export type Estimate = {
  model: string;
  prompt_version: string;
  /** Distinct texts of the stored postings. */
  texts: number;
  /** Texts this model has already answered for this prompt: they cost nothing. */
  answered: number;
  /** Texts the run would ask about, after the limit. */
  to_read: number;
  per_text_usd: number;
  /** `history`: the average of what this model's valid answers cost so far; `assumed`: it has none yet. */
  basis: 'history' | 'assumed';
  estimated_usd: number;
};

/** How many texts a run would read and what that would cost, without asking the model anything. */
export async function estimateEnrichment(db: Connection, model: string, options: { force?: boolean; limit?: number } = {}): Promise<Estimate> {
  const texts = await postingTexts(db);
  const cached = new Set((await db.query<{ text_hash: string }>(
    'SELECT text_hash FROM radar_enrichments WHERE model = $1 AND prompt_version = $2 AND valid', [model, ENRICH_PROMPT_VERSION])).rows.map(row => row.text_hash));
  const pending = texts.filter(text => options.force || !cached.has(text.hash)).length;
  const toRead = Math.min(pending, options.limit ?? Infinity);
  const history = (await db.query<{ n: number; average: string | null }>(
    'SELECT count(*)::int AS n, avg(cost_usd) AS average FROM radar_enrichments WHERE model = $1 AND valid AND cost_usd IS NOT NULL', [model])).rows[0];
  const basis = history.n > 0 && history.average !== null ? 'history' : 'assumed';
  const perText = basis === 'history' ? Number(history.average) : ASSUMED_COST_PER_TEXT;
  return {
    model, prompt_version: ENRICH_PROMPT_VERSION, texts: texts.length, answered: texts.length - texts.filter(text => !cached.has(text.hash)).length,
    to_read: toRead, per_text_usd: perText, basis, estimated_usd: Math.round(toRead * perText * 1e4) / 1e4,
  };
}

/** The model whose answers are the AI values now: the one of the last successful run that applied answers. */
export async function appliedModel(db: Connection) {
  const row = (await db.query<{ model: string }>(
    `SELECT stats->>'model' AS model FROM radar_pipeline_runs WHERE kind = 'enrich' AND status = 'ok'
       AND stats->'applied' IS NOT NULL AND stats->'applied' <> 'null'::jsonb ORDER BY finished_at DESC LIMIT 1`)).rows[0];
  return row?.model ?? null;
}

export type EnrichOptions = {
  ai: OpenRouterClient;
  /** Write the answers as AI values and resolve again (default). Without it, answers are only stored, for comparison. */
  apply?: boolean;
  /** Ask the model about at most this many texts in this run. */
  limit?: number;
  /** Ask again even when a stored answer exists. */
  force?: boolean;
  concurrency?: number;
  configDirectory?: string;
  log?: (message: string) => void;
  /** Called after each text, for the progress bar of the data page. */
  onProgress?: (answered: number, total: number) => void;
};

type Text = { hash: string; title: string; text: string; jobIds: string[] };
type Outcome = { enrichment: Enrichment | null; errors: string[]; usage: Usage; attempts: number; failed?: string; fatal?: Error };

/** Errors about the account rather than the text (bad key, no credit, a spending limit): every further request would fail too. */
export const accountError = (error: unknown) => error instanceof OpenRouterError
  && (error.status === 401 || error.status === 402 || (error.status === 403 && /limit|credit/i.test(error.message)));
/** A run stops after this many failed requests in a row, so that an outage does not fill the table with failures. */
const MAX_FAILURES_IN_A_ROW = 10;

export async function runEnrichment(db: Connection, options: EnrichOptions) {
  const concurrency = options.concurrency ?? 6;
  if (options.limit !== undefined && !(Number.isInteger(options.limit) && options.limit >= 0)) throw new Error('The limit must be a whole number of 0 or more.');
  if (!(Number.isInteger(concurrency) && concurrency >= 1)) throw new Error('The concurrency must be a whole number of 1 or more.');
  if (await activeRun(db, 'enrich', RUN_SOURCE)) throw new Error('An enrichment is already running.');
  const log = options.log ?? (() => undefined);
  const { context, reference } = await enrichmentSetup(db, options.configDirectory);
  const model = options.ai.model;
  const texts = await postingTexts(db);
  if (!texts.length) throw new Error('No postings with text: run `npm run pipeline -- ingest <source> <file>` first.');

  const runId = await startRun(db, 'enrich', RUN_SOURCE, `${model} ${ENRICH_PROMPT_VERSION}`);
  try {
    const cached = new Set((await db.query<{ text_hash: string }>(
      'SELECT text_hash FROM radar_enrichments WHERE model = $1 AND prompt_version = $2 AND valid', [model, ENRICH_PROMPT_VERSION])).rows.map(row => row.text_hash));
    const todo = texts.filter(text => options.force || !cached.has(text.hash)).slice(0, options.limit ?? Infinity);
    log(`${texts.length} distinct texts, ${texts.length - texts.filter(text => !cached.has(text.hash)).length} answered before, asking ${model} about ${todo.length}`);

    // Per text, rows store what the kept answers cost; the client's total also counts answers it had to discard.
    const before = { ...options.ai.usage };
    const usage = emptyUsage();
    const counts = { asked: 0, retried: 0, clean: 0, with_errors: 0, failed: 0 };
    let next = 0;
    let failuresInARow = 0;
    let stop: Error | null = null;
    const store = (text: Text, outcome: Outcome) => db.transaction(async tx => {
      // A new valid answer replaces the old one (--force) in the same transaction, so a text never loses its answer.
      if (outcome.enrichment) {
        await tx.query('UPDATE radar_enrichments SET valid = false WHERE text_hash = $1 AND model = $2 AND prompt_version = $3 AND valid', [text.hash, model, ENRICH_PROMPT_VERSION]);
      }
      await tx.query(
        `INSERT INTO radar_enrichments(job_id, run_id, model, prompt_version, text_hash, input_tokens, output_tokens, cost_usd, response, valid, errors)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [text.jobIds[0], runId, model, ENRICH_PROMPT_VERSION, text.hash, outcome.usage.input_tokens, outcome.usage.output_tokens,
          Math.round(outcome.usage.cost_usd * 1e6) / 1e6, outcome.enrichment ? JSON.stringify(outcome.enrichment) : null, outcome.enrichment !== null,
          JSON.stringify(outcome.failed ? [outcome.failed, ...outcome.errors] : outcome.errors)]);
    });
    const worker = async () => {
      try {
        while (!stop && next < todo.length) {
          const text = todo[next++];
          const outcome = await enrichText(options.ai, context, reference, text);
          addUsage(usage, outcome.usage);
          if (outcome.fatal) stop = outcome.fatal;
          // A text that was not answered because of the account is not the text's failure: nothing is stored.
          if (outcome.fatal && !outcome.enrichment) return;
          failuresInARow = outcome.failed ? failuresInARow + 1 : 0;
          if (failuresInARow >= MAX_FAILURES_IN_A_ROW) stop = new Error(`${MAX_FAILURES_IN_A_ROW} requests in a row failed, the last with ${outcome.failed}`);
          counts.asked++;
          if (outcome.attempts > 1) counts.retried++;
          if (!outcome.enrichment) counts.failed++;
          else counts[outcome.errors.length ? 'with_errors' : 'clean']++;
          await store(text, outcome);
          options.onProgress?.(counts.asked, todo.length);
          if (counts.asked % 25 === 0) log(`${counts.asked}/${todo.length} asked, USD ${usage.cost_usd.toFixed(3)}`);
        }
      } catch (error) {
        // Stop the other workers too: none may go on asking after the run has failed.
        stop ??= error instanceof Error ? error : new Error(String(error));
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
    const stopped = stop as Error | null; // set inside the workers, which TypeScript does not follow
    if (stopped) {
      throw new Error(`Enrichment stopped after ${counts.asked} of ${todo.length} texts (USD ${usage.cost_usd.toFixed(3)}): ${stopped.message}`
        + ' The answers so far are stored; run again to continue.');
    }

    const applied = options.apply === false ? null : await applyEnrichments(db, model, options.configDirectory);
    const report = {
      model, prompt_version: ENRICH_PROMPT_VERSION, texts: texts.length, jobs: texts.reduce((sum, text) => sum + text.jobIds.length, 0),
      answered_before: texts.length - texts.filter(text => !cached.has(text.hash)).length, ...counts,
      usage: { stored: usage, total: {
        calls: options.ai.usage.calls - before.calls, input_tokens: options.ai.usage.input_tokens - before.input_tokens,
        output_tokens: options.ai.usage.output_tokens - before.output_tokens,
        cost_usd: Math.round((options.ai.usage.cost_usd - before.cost_usd) * 1e6) / 1e6,
      } },
      applied,
    };
    await finishRun(db, runId, 'ok', report);
    return { runId, report };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}

/** The distinct texts of the postings of every source that are not deleted, with the jobs that share each one. */
async function postingTexts(db: Connection): Promise<Text[]> {
  const rows = (await db.query<{ id: string; title: string; text_clean: string; text_hash: string }>(
    `SELECT id, title, text_clean, text_hash FROM radar_jobs
     WHERE NOT deleted AND excluded_reason IS NULL AND text_clean IS NOT NULL ORDER BY id`)).rows;
  const texts = new Map<string, Text>();
  for (const row of rows) {
    const known = texts.get(row.text_hash);
    if (known) known.jobIds.push(row.id);
    else texts.set(row.text_hash, { hash: row.text_hash, title: row.title, text: row.text_clean, jobIds: [row.id] });
  }
  return [...texts.values()];
}

/** Asks once, checks, and asks a second time with the problems listed when a check failed; keeps the better answer. */
export async function enrichText(ai: OpenRouterClient, context: EnrichContext, reference: Reference, posting: { title: string; text: string }): Promise<Outcome> {
  const usage = emptyUsage();
  let first;
  try {
    const answer = await askEnrichment(ai, context, posting);
    addUsage(usage, answer.usage);
    first = { answer: answer.json, ...verifyEnrichment(answer.json, posting, reference) };
  } catch (error) {
    if (accountError(error)) return { enrichment: null, errors: [], usage, attempts: 1, fatal: error as Error };
    return { enrichment: null, errors: [], usage, attempts: 1, failed: `request failed: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (first.enrichment && !first.errors.length) return { enrichment: first.enrichment, errors: [], usage, attempts: 1 };
  try {
    const answer = await askEnrichment(ai, context, posting, { answer: first.answer, problems: first.errors.slice(0, 20) });
    addUsage(usage, answer.usage);
    const second = verifyEnrichment(answer.json, posting, reference);
    const better = second.enrichment && (!first.enrichment || second.errors.length <= first.errors.length) ? second : first;
    return { enrichment: better.enrichment, errors: better.errors, usage, attempts: 2 };
  } catch (error) {
    const fatal = accountError(error) ? error as Error : undefined;
    // Without a usable first answer, a failed retry is a failed request: it counts towards the stop after 10.
    const failed = !first.enrichment && !fatal ? `request failed: ${error instanceof Error ? error.message : String(error)}` : undefined;
    return { enrichment: first.enrichment, errors: first.errors, usage, attempts: 2, fatal, failed };
  }
}

/** Version numbers at the end of a tool name: "Java 17", "Windows Server 2019", "Angular 16+". */
const versionless = (name: string) => name.replace(/(?:\s+v?\d[\d.x]*\+?)+$/i, '').trim();

/**
 * Tool names → skill ids through our aliases and ESCO's. A name that is a spoken language or a soft skill is not a
 * tool: it maps to 'not-a-tool', so that it is neither a skill row nor an unknown term. null: no skill matches.
 */
export async function resolveToolNames(db: Connection, names: string[]) {
  const distinct = [...new Set(names)];
  const variants = (name: string) => [...new Set([name, plainLabel(name), versionless(plainLabel(name))].filter(Boolean))];
  const found = await lookupMany(db, 'skill', distinct.flatMap(variants));
  const resolved = new Map<string, string | null | 'not-a-tool'>();
  const rest: string[] = [];
  for (const name of distinct) {
    const match = variants(name).map(variant => found.get(variant)).find(result => result?.status === 'match');
    if (match?.concept_id) resolved.set(name, match.concept_id);
    else rest.push(name);
  }
  const compactOf = (name: string) => normalize(versionless(plainLabel(name))).replace(/ /g, '');
  const compact = await compactMatches(db, 'skill', rest.map(compactOf));
  for (const name of rest) {
    const hits = compact.get(compactOf(name)) ?? [];
    const ours = hits.filter(hit => hit.origin === 'radar');
    const ids = [...new Set((ours.length ? ours : hits).map(hit => hit.concept_id))];
    resolved.set(name, ids.length === 1 ? ids[0] : null);
  }
  const kinds = new Map((await db.query<{ id: string; kind: string }>('SELECT id, kind FROM radar_skills WHERE id = ANY($1::text[])',
    [[...new Set([...resolved.values()].filter(Boolean))]])).rows.map(row => [row.id, row.kind]));
  for (const [name, id] of resolved) if (id && !['hard', 'other'].includes(kinds.get(id) ?? '')) resolved.set(name, 'not-a-tool');
  return resolved;
}

const levelRank = (level: string | null) => ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(level ?? '');

/**
 * Writes the stored answers of one model as the AI values of every job, replacing any earlier model's, then
 * recomputes inferred skills and resolves again. Runs in one transaction.
 */
export async function applyEnrichments(db: Connection, model: string, configDirectory?: string) {
  const entry = await readEntryTerms(configDirectory);
  return db.transaction(async tx => {
    const answers = new Map((await tx.query<{ text_hash: string; response: Enrichment; errors: string[] }>(
      `SELECT DISTINCT ON (text_hash) text_hash, response, errors FROM radar_enrichments
       WHERE model = $1 AND prompt_version = $2 AND valid ORDER BY text_hash, created_at DESC`, [model, ENRICH_PROMPT_VERSION])).rows
      .map(row => [row.text_hash, row]));
    // Applying a model without answers (a typo in --model) would wipe every AI value.
    if (!answers.size) throw new Error(`No stored answers of ${model} for prompt ${ENRICH_PROMPT_VERSION}: nothing to apply.`);
    const jobs = (await tx.query<{ id: string; text_hash: string | null; deleted: boolean }>(
      'SELECT id, text_hash, deleted FROM radar_jobs')).rows;
    const allIds = jobs.map(job => job.id);
    const enriched = jobs.filter(job => job.text_hash && answers.has(job.text_hash));
    const failedTexts = new Set((await tx.query<{ text_hash: string }>(
      `SELECT DISTINCT text_hash FROM radar_enrichments e WHERE model = $1 AND prompt_version = $2 AND NOT valid AND response IS NULL
         AND NOT EXISTS (SELECT 1 FROM radar_enrichments v WHERE v.text_hash = e.text_hash AND v.model = e.model AND v.prompt_version = e.prompt_version AND v.valid)`,
      [model, ENRICH_PROMPT_VERSION])).rows.map(row => row.text_hash));

    // Remove every AI value, so that switching models leaves nothing of the previous one.
    await tx.query('UPDATE radar_job_fields SET ai_value = NULL, ai_evidence = NULL, ai_confidence = NULL WHERE job_id = ANY($1::text[])', [allIds]);
    await tx.query("DELETE FROM radar_job_skills WHERE origin = 'ai' AND job_id = ANY($1::text[])", [allIds]);
    await tx.query("DELETE FROM radar_job_languages WHERE origin = 'ai' AND job_id = ANY($1::text[])", [allIds]);

    const tools = await resolveToolNames(tx, [...answers.values()].flatMap(answer => answer.response.tools.map(tool => tool.name)));
    const fieldRows: Record<string, unknown>[] = [];
    const skillRows: Record<string, unknown>[] = [];
    const languageRows: Record<string, unknown>[] = [];
    const unknownTerms = new Map<string, { term: string; texts: Set<string> }>();
    for (const job of enriched) {
      const answer = answers.get(job.text_hash!)!.response;
      const field = (name: string, value: unknown, evidence: string | null) => fieldRows.push({ job_id: job.id, field: name, ai_value: value ?? null, ai_evidence: evidence });
      field('is_it', answer.is_it?.value, answer.is_it?.quote ?? null);
      field('role_family', answer.role_family?.value, answer.role_family?.quote ?? null);
      field('entry_level', answer.entry_level.value, answer.entry_level.quote);
      field('seniority', answer.seniority?.value, answer.seniority?.quote ?? null);
      field('experience_min_years', answer.experience_min_years?.value, answer.experience_min_years?.quote ?? null);
      field('education_level', answer.education_level?.value, answer.education_level?.quote ?? null);
      field('remote', answer.remote?.value, answer.remote?.quote ?? null);
      field('posting_language', answer.text_language, null);

      const skills = new Map<string, { requirement: Requirement; evidence: string }>();
      const addSkill = (id: string, requirement: Requirement, evidence: string) => {
        const known = skills.get(id);
        skills.set(id, known ? { requirement: stronger(known.requirement, requirement), evidence: known.evidence } : { requirement, evidence });
      };
      for (const tool of answer.tools) {
        const id = tools.get(tool.name);
        if (id === 'not-a-tool') continue;
        if (id) addSkill(id, tool.requirement, tool.quote);
        else {
          const norm = normalize(tool.name);
          if (!norm) continue;
          if (!unknownTerms.has(norm)) unknownTerms.set(norm, { term: tool.name, texts: new Set() });
          unknownTerms.get(norm)!.texts.add(job.text_hash!);
        }
      }
      for (const skill of answer.soft_skills) addSkill(skill.id, 'unknown', skill.quote);
      for (const [skill_id, value] of skills) skillRows.push({ job_id: job.id, skill_id, origin: 'ai', ...value });

      const languages = new Map<string, { min_level: string | null; requirement: Requirement; evidence: string }>();
      for (const language of answer.languages) {
        const known = languages.get(language.code);
        languages.set(language.code, known
          ? { min_level: levelRank(language.min_level) > levelRank(known.min_level) ? language.min_level : known.min_level, requirement: stronger(known.requirement, language.requirement), evidence: known.evidence }
          : { min_level: language.min_level, requirement: language.requirement, evidence: language.quote });
      }
      for (const [language, value] of languages) languageRows.push({ job_id: job.id, language, origin: 'ai', ...value });
    }
    await bulkInsert(tx, 'radar_job_fields', [['job_id', 'text'], ['field', 'text'], ['ai_value', 'jsonb'], ['ai_evidence', 'text']],
      fieldRows, { conflict: ['job_id', 'field'] });
    await bulkInsert(tx, 'radar_job_skills', [['job_id', 'text'], ['skill_id', 'text'], ['origin', 'text'], ['requirement', 'text'], ['evidence', 'text']], skillRows);
    await bulkInsert(tx, 'radar_job_languages', [['job_id', 'text'], ['language', 'text'], ['origin', 'text'], ['min_level', 'text'], ['requirement', 'text'], ['evidence', 'text']], languageRows);
    // Unknown tool names are counted in texts of the applied model; open terms it no longer names go away.
    await tx.query("DELETE FROM radar_unknown_terms WHERE concept_type = 'skill' AND status = 'open' AND NOT (term_norm = ANY($1::text[]))", [[...unknownTerms.keys()]]);
    await bulkInsert(tx, 'radar_unknown_terms', [['concept_type', 'text'], ['term_norm', 'text'], ['term', 'text'], ['count', 'integer']],
      [...unknownTerms].map(([term_norm, { term, texts }]) => ({ concept_type: 'skill', term_norm, term, count: texts.size })),
      { conflict: ['concept_type', 'term_norm'], update: ['count'] });

    // Check failures: one invalid_ai issue per job, closed when a later answer passes.
    const invalid = jobs.filter(job => job.text_hash && !job.deleted && (failedTexts.has(job.text_hash) || (answers.get(job.text_hash)?.errors.length ?? 0) > 0))
      .map(job => ({ job_id: job.id, detail: { model, prompt_version: ENRICH_PROMPT_VERSION, errors: failedTexts.has(job.text_hash!) ? ['no usable answer'] : answers.get(job.text_hash!)!.errors.slice(0, 10) } }));
    await tx.query(
      `UPDATE radar_issues SET status = 'resolved', resolution = 'no longer applies to the applied answers', resolved_at = now()
       WHERE kind = 'invalid_ai' AND status = 'open' AND job_id = ANY($1::text[]) AND NOT (job_id = ANY($2::text[]))`,
      [allIds, invalid.map(issue => issue.job_id)]);
    if (invalid.length) {
      await tx.query(
        `INSERT INTO radar_issues(job_id, kind, field, detail)
         SELECT job_id, 'invalid_ai', NULL, detail FROM jsonb_to_recordset($1::jsonb) AS t(job_id text, detail jsonb)
         ON CONFLICT ((coalesce(job_id, '')), kind, (coalesce(field, ''))) WHERE status = 'open' DO UPDATE SET detail = excluded.detail`,
        [JSON.stringify(invalid)]);
    }

    await recomputeInferredSkills(tx, allIds);
    const resolution = await applyResolution(tx, allIds, { families: await readFamilies(tx), entry });
    const mappedTools = [...tools.values()].filter(id => id && id !== 'not-a-tool').length;
    return {
      jobs: enriched.length, ai_skill_rows: skillRows.length, ai_language_rows: languageRows.length,
      tool_names: tools.size, tool_names_mapped: mappedTools, not_tools: [...tools.values()].filter(id => id === 'not-a-tool').length, unknown_terms: unknownTerms.size,
      invalid_ai_issues: invalid.length, conflict_or_consistency_issues: resolution.issues,
    };
  });
}

// Comparing models ------------------------------------------------------------------------------------

const scalarFields = ['is_it', 'role_family', 'entry_level', 'experience_min_years', 'education_level', 'remote', 'text_language'] as const;
type ScalarField = typeof scalarFields[number];
const scalar = (answer: Enrichment, field: ScalarField): unknown => {
  if (field === 'text_language') return answer.text_language;
  return answer[field]?.value ?? null;
};
const setOf = (answer: Enrichment, list: 'tools' | 'languages' | 'soft_skills') => new Set<string>(
  list === 'tools' ? answer.tools.map(tool => normalize(versionless(tool.name))) : list === 'languages' ? answer.languages.map(language => language.code) : answer.soft_skills.map(skill => skill.id));
const jaccard = (a: Set<string>, b: Set<string>) => {
  const union = new Set([...a, ...b]).size;
  return union ? [...a].filter(item => b.has(item)).length / union : 1;
};
const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

/** Compared with the source's own value: the share of texts where both give a value and the values are equal. */
export const sourceFields = { is_it: 'is_it', role_family: 'role_family', entry_level: 'entry_level', posting_language: 'text_language' } as const;
export type Agreement = { agree: number; compared: number };
export type ModelSummary = {
  model: string; texts: number; clean: number; with_errors: number; failed: number; requests: number;
  input_tokens: number; output_tokens: number; cost_usd: number; source: Record<keyof typeof sourceFields, Agreement>;
};
export type ModelPair = { a: string; b: string; texts: number; fields: Record<ScalarField, number | null>; tools: number | null; languages: number | null; soft_skills: number | null };

/**
 * What each model answered for the current prompt about the current postings' texts, how often its checks failed,
 * what it cost, and how the models agree.
 */
export async function compareModels(db: Connection) {
  const rows = (await db.query<{ model: string; text_hash: string; valid: boolean; response: Enrichment | null; errors: string[]; input_tokens: number | null; output_tokens: number | null; cost_usd: string | null }>(
    `SELECT model, text_hash, valid, response, errors, input_tokens, output_tokens, cost_usd FROM radar_enrichments e
     WHERE prompt_version = $1 AND EXISTS (SELECT 1 FROM radar_jobs j WHERE j.text_hash = e.text_hash AND NOT j.deleted)
     ORDER BY created_at`, [ENRICH_PROMPT_VERSION])).rows;
  const theirsByText = new Map<string, Map<string, unknown>>();
  for (const row of (await db.query<{ text_hash: string; field: string; source_value: unknown }>(
    `SELECT DISTINCT ON (j.text_hash, f.field) j.text_hash, f.field, f.source_value FROM radar_jobs j JOIN radar_job_fields f ON f.job_id = j.id
     WHERE j.text_hash IS NOT NULL AND f.field = ANY($1::text[]) AND f.source_value IS NOT NULL AND f.source_value <> 'null'::jsonb
     ORDER BY j.text_hash, f.field, j.id`, [Object.keys(sourceFields)])).rows) {
    if (!theirsByText.has(row.text_hash)) theirsByText.set(row.text_hash, new Map());
    theirsByText.get(row.text_hash)!.set(row.field, row.source_value);
  }

  const answers = new Map<string, Map<string, { response: Enrichment; errors: string[] }>>();
  const summaries = new Map<string, ModelSummary>();
  const asked = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!summaries.has(row.model)) {
      summaries.set(row.model, { model: row.model, texts: 0, clean: 0, with_errors: 0, failed: 0, requests: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0,
        source: Object.fromEntries(Object.keys(sourceFields).map(field => [field, { agree: 0, compared: 0 }])) as ModelSummary['source'] });
      answers.set(row.model, new Map());
      asked.set(row.model, new Set());
    }
    const summary = summaries.get(row.model)!;
    summary.requests++;
    summary.input_tokens += row.input_tokens ?? 0;
    summary.output_tokens += row.output_tokens ?? 0;
    summary.cost_usd += Number(row.cost_usd ?? 0);
    asked.get(row.model)!.add(row.text_hash);
    if (row.valid && row.response) answers.get(row.model)!.set(row.text_hash, { response: row.response, errors: row.errors });
  }
  for (const [model, summary] of summaries) {
    const byText = answers.get(model)!;
    summary.texts = byText.size;
    summary.failed = asked.get(model)!.size - byText.size;
    for (const [hash, { response, errors }] of byText) {
      summary[errors.length ? 'with_errors' : 'clean']++;
      for (const [field, own] of Object.entries(sourceFields) as [keyof typeof sourceFields, ScalarField][]) {
        const theirs = theirsByText.get(hash)?.get(field);
        const ours = scalar(response, own);
        if (theirs === undefined || ours === null) continue;
        summary.source[field].compared++;
        if (JSON.stringify(theirs) === JSON.stringify(ours)) summary.source[field].agree++;
      }
    }
  }

  const models = [...summaries.keys()].sort();
  const pairs: ModelPair[] = [];
  for (const [index, a] of models.entries()) {
    for (const b of models.slice(index + 1)) {
      const both = [...answers.get(a)!.keys()].filter(hash => answers.get(b)!.has(hash));
      const left = (hash: string) => answers.get(a)!.get(hash)!.response;
      const right = (hash: string) => answers.get(b)!.get(hash)!.response;
      pairs.push({
        a, b, texts: both.length,
        fields: Object.fromEntries(scalarFields.map(field => [field,
          mean(both.map(hash => Number(JSON.stringify(scalar(left(hash), field)) === JSON.stringify(scalar(right(hash), field)))))])) as ModelPair['fields'],
        tools: mean(both.map(hash => jaccard(setOf(left(hash), 'tools'), setOf(right(hash), 'tools')))),
        languages: mean(both.map(hash => jaccard(setOf(left(hash), 'languages'), setOf(right(hash), 'languages')))),
        soft_skills: mean(both.map(hash => jaccard(setOf(left(hash), 'soft_skills'), setOf(right(hash), 'soft_skills')))),
      });
    }
  }
  return { prompt_version: ENRICH_PROMPT_VERSION, models: models.map(model => summaries.get(model)!), pairs };
}
