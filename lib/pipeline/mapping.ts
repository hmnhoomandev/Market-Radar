// x28 tag mapping (plan §4.3, step 5): every JOB, SKILL and numeric JOB_EXPERIENCE tag of the loaded jobs gets
// a concept, in this order:
//   1. reviewed rows from config/x28-tag-map.csv (in Git) — they always win;
//   2. exact or alias match of the tag label (lookup.ts), also with spaces removed ("Software-Entwickler");
//   3. candidates from the local index plus the AI's choice (lib/ai/map-tags.ts), or "no match";
// then the jobs are re-projected, so occupations, families, IT status and skills follow the new map.
// Automatic rows are kept on later runs unless --refresh; tags without a row are tried again.

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Connection } from '../data/db';
import { addUsage, emptyUsage, type OpenRouterClient } from '../ai/openrouter';
import { chooseCandidates, expandTags, inBatches, MAP_PROMPT_VERSION, type ChoiceItem, type TagItem } from '../ai/map-tags';
import { mappingMethods, x28MappedTagTypes as MAPPED_TAG_TYPES, type MappingMethod, type X28MappedTagType as MappedTagType } from '../domain/vocabulary';
import { buildCandidateIndex, type Candidate, type CandidateIndex } from '../taxonomy/candidates';
import { parseCsv } from '../taxonomy/csv';
import { lookupMany } from '../taxonomy/lookup';
import { normalize } from '../taxonomy/normalize';
import { activeRun, finishRun, startRun } from './runs';
import { bulkInsert } from './sql';
import { tagCoverage } from './status';
import { reprojectX28 } from './load';

const conceptTypeOf = (type: MappedTagType) => (type === 'JOB' ? 'occupation' : 'skill');
/** Tags in at least this many jobs that stay unmapped become unmapped_tag issues. */
export const FREQUENT_TAG_JOBS = 3;

export type SourceTag = { tag_type: MappedTagType; tag_id: string; label: string; jobs: number; examples: string[] };
type MapRow = {
  source: 'x28'; tag_type: MappedTagType; tag_id: string; tag_label: string; concept_type: string; concept_id: string | null;
  method: MappingMethod; confidence: number; reviewed: boolean; taxonomy_version_id: number | null;
};
const key = (type: string, id: string) => `${type}:${id}`;

/** Removes parenthesised qualifiers: "ServiceNow (Tools ITSM)" → "ServiceNow". */
export const plainLabel = (label: string) => label.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

export async function readTagMap(directory = resolve('config')) {
  const text = await readFile(join(directory, 'x28-tag-map.csv'), 'utf8').catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  });
  try { return parseCsv(text); } catch (error) { throw new Error(`x28-tag-map.csv: ${(error as Error).message}`); }
}

/** The distinct mappable tags of the loaded x28 jobs, with the number of jobs and up to three example phrases. */
export async function sourceTags(db: Connection): Promise<SourceTag[]> {
  return (await db.query<SourceTag>(
    `SELECT tag_type, tag_id, min(label) AS label, count(*)::int AS jobs,
            coalesce((array_agg(DISTINCT phrase) FILTER (WHERE phrase IS NOT NULL))[1:3], '{}') AS examples
     FROM radar_job_tags t JOIN radar_jobs j ON j.id = t.job_id
     WHERE j.source = 'x28' AND tag_type = ANY($1::text[]) AND tag_id !~ '^NOGA'
     GROUP BY tag_type, tag_id ORDER BY count(*) DESC, tag_type, tag_id`, [[...MAPPED_TAG_TYPES]])).rows;
}

export type MapOptions = {
  /** The AI client; without it, tags that need the AI stay unmapped. */
  ai?: OpenRouterClient | null;
  /** Re-map tags that already have an automatic mapping. Reviewed rows are never touched. */
  refresh?: boolean;
  configDirectory?: string;
  log?: (message: string) => void;
  expandBatch?: number;
  chooseBatch?: number;
  concurrency?: number;
};

export async function runX28Mapping(db: Connection, options: MapOptions = {}) {
  if (await activeRun(db, 'map', 'x28')) throw new Error('An x28 mapping run is already running.');
  if (!(await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_job_tags")).rows[0].n) {
    throw new Error('No x28 tags loaded: run `npm run pipeline -- ingest x28 <file>` first.');
  }
  const runId = await startRun(db, 'map', 'x28', 'config/x28-tag-map.csv');
  try {
    const report = await mapTags(db, options);
    const projection = await reprojectX28(db, options.configDirectory);
    const issues = await refreshUnmappedIssues(db);
    const coverage = await tagCoverage(db);
    const stats = { ...report, projection, unmapped_issues: issues, coverage };
    await finishRun(db, runId, 'ok', stats, report.warnings);
    return { runId, report: stats };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}

async function mapTags(db: Connection, options: MapOptions) {
  const log = options.log ?? (() => undefined);
  const warnings: string[] = [];
  const version = (await db.query<{ id: number | null }>(
    "SELECT max(id) AS id FROM radar_taxonomy_versions WHERE source = 'esco'")).rows[0].id;
  const row = (tag: { tag_type: MappedTagType; tag_id: string; label: string }, concept_id: string | null, method: MappingMethod,
    confidence: number, reviewed: boolean): MapRow => ({
    source: 'x28', tag_type: tag.tag_type, tag_id: tag.tag_id, tag_label: tag.label, concept_type: conceptTypeOf(tag.tag_type),
    concept_id, method, confidence: Math.round(confidence * 1000) / 1000, reviewed, taxonomy_version_id: version,
  });
  const columns: [string, string][] = [['source', 'text'], ['tag_type', 'text'], ['tag_id', 'text'], ['tag_label', 'text'],
    ['concept_type', 'text'], ['concept_id', 'text'], ['method', 'text'], ['confidence', 'real'], ['reviewed', 'boolean'],
    ['taxonomy_version_id', 'integer'], ['updated_at', 'timestamptz']];
  const save = (rows: MapRow[]) => {
    const now = new Date().toISOString();
    return bulkInsert(db, 'radar_source_tag_map', columns, rows.map(item => ({ ...item, updated_at: now })),
      { conflict: ['source', 'tag_type', 'tag_id'] });
  };

  // 1. Reviewed rows from Git. Removing a row from the file hands the tag back to the automatic steps.
  const csv = await readTagMap(options.configDirectory);
  const errors: string[] = [];
  const reviewed: MapRow[] = [];
  const seen = new Set<string>();
  for (const [index, line] of csv.entries()) {
    const type = MAPPED_TAG_TYPES.find(known => known === line.tag_type);
    const where = `x28-tag-map.csv row ${index + 1} (${line.tag_type}:${line.tag_id})`;
    if (!type || !line.tag_id) { errors.push(`${where}: tag_type must be JOB, SKILL or JOB_EXPERIENCE, with a tag_id`); continue; }
    if (seen.has(key(type, line.tag_id))) { errors.push(`${where}: appears twice`); continue; }
    seen.add(key(type, line.tag_id));
    const method = (line.method || 'manual') as MappingMethod;
    if (!mappingMethods.includes(method)) { errors.push(`${where}: method must be one of ${mappingMethods.join(', ')}`); continue; }
    reviewed.push(row({ tag_type: type, tag_id: line.tag_id, label: line.tag_label || line.tag_id }, line.concept_id || null, method, 1, true));
  }
  for (const type of ['occupation', 'skill'] as const) {
    const ids = reviewed.filter(item => item.concept_type === type && item.concept_id).map(item => item.concept_id!);
    const table = type === 'occupation' ? 'radar_occupations' : 'radar_skills';
    const known = new Set((await db.query<{ id: string }>(`SELECT id FROM ${table} WHERE id = ANY($1::text[])`, [ids])).rows.map(item => item.id));
    for (const item of reviewed) {
      if (item.concept_type === type && item.concept_id && !known.has(item.concept_id)) errors.push(`x28-tag-map.csv ${item.tag_type}:${item.tag_id}: unknown ${type} ${item.concept_id}`);
    }
  }
  if (errors.length) throw new Error(`x28-tag-map.csv has errors:\n- ${errors.join('\n- ')}`);
  await db.query("DELETE FROM radar_source_tag_map WHERE source = 'x28' AND tag_type = ANY($1::text[]) AND reviewed", [[...MAPPED_TAG_TYPES]]);
  if (reviewed.length) await save(reviewed);

  // What is left to do.
  const tags = await sourceTags(db);
  const existing = new Map((await db.query<{ tag_type: string; tag_id: string; reviewed: boolean }>(
    "SELECT tag_type, tag_id, reviewed FROM radar_source_tag_map WHERE source = 'x28' AND tag_type = ANY($1::text[])",
    [[...MAPPED_TAG_TYPES]])).rows.map(item => [key(item.tag_type, item.tag_id), item]));
  const todo = tags.filter(tag => {
    const known = existing.get(key(tag.tag_type, tag.tag_id));
    return !known || (!known.reviewed && options.refresh);
  });
  log(`${tags.length} tags, ${reviewed.length} reviewed rows in Git, ${todo.length} to map`);

  // 2. Exact and alias matches, then the same with spaces removed.
  const lexical: MapRow[] = [];
  const ambiguous = new Map<string, string[]>();
  const lexicalStats = { exact: 0, alias: 0, compact: 0, ambiguous: 0 };
  for (const type of ['occupation', 'skill'] as const) {
    const group = todo.filter(tag => conceptTypeOf(tag.tag_type) === type);
    if (!group.length) continue;
    const terms = [...new Set(group.flatMap(tag => [tag.label, plainLabel(tag.label)]))];
    const found = await lookupMany(db, type, terms);
    const conceptLabels = await preferredLabels(db, type, [...found.values()].flatMap(result => result.concept_id ? [result.concept_id] : []));
    const compactNeeded: SourceTag[] = [];
    for (const tag of group) {
      const results = [found.get(tag.label)!, found.get(plainLabel(tag.label))!];
      const match = results.find(result => result.status === 'match');
      if (match?.concept_id) {
        const ours = match.candidates.some(candidate => candidate.origin === 'radar');
        const exact = conceptLabels.get(match.concept_id)?.has(normalize(tag.label)) || conceptLabels.get(match.concept_id)?.has(normalize(plainLabel(tag.label)));
        lexical.push(row(tag, match.concept_id, exact ? 'exact' : 'alias', exact ? (ours ? 1 : 0.95) : ours ? 0.95 : 0.8, ours));
        lexicalStats[exact ? 'exact' : 'alias']++;
      } else if (results.some(result => result.status === 'ambiguous')) {
        ambiguous.set(key(tag.tag_type, tag.tag_id), [...new Set(results.flatMap(result => result.candidates.map(candidate => candidate.concept_id)))]);
        lexicalStats.ambiguous++;
      } else compactNeeded.push(tag);
    }
    const compact = await compactMatches(db, type, compactNeeded.map(tag => normalize(plainLabel(tag.label)).replace(/ /g, '')));
    for (const tag of compactNeeded) {
      const hits = compact.get(normalize(plainLabel(tag.label)).replace(/ /g, '')) ?? [];
      const ours = hits.filter(hit => hit.origin === 'radar');
      const ids = [...new Set((ours.length ? ours : hits).map(hit => hit.concept_id))];
      if (ids.length === 1) {
        lexical.push(row(tag, ids[0], 'alias', ours.length ? 0.9 : 0.75, ours.length > 0));
        lexicalStats.compact++;
      } else if (ids.length > 1) {
        ambiguous.set(key(tag.tag_type, tag.tag_id), ids);
        lexicalStats.ambiguous++;
      }
    }
  }
  if (lexical.length) await save(lexical);
  log(`lexical: ${JSON.stringify(lexicalStats)}`);

  // 3. Candidates and the AI's choice.
  const done = new Set(lexical.map(item => key(item.tag_type, item.tag_id)));
  const rest = todo.filter(tag => !done.has(key(tag.tag_type, tag.tag_id)));
  const usage = emptyUsage();
  const aiStats = { asked: 0, mapped: 0, none: 0, failed: 0, without_candidates: 0, model: options.ai?.model ?? null, prompt_version: MAP_PROMPT_VERSION, usage };
  if (rest.length && !options.ai) {
    warnings.push(`${rest.length} tags need the AI step; set OPENROUTER_API_KEY or run without --no-ai`);
  } else if (rest.length && options.ai) {
    const ai = options.ai;
    const before = { ...ai.usage };
    const indexes = new Map<string, CandidateIndex>();
    for (const type of new Set(rest.map(tag => conceptTypeOf(tag.tag_type)))) {
      log(`building the ${type} candidate index`);
      indexes.set(type, await buildCandidateIndex(db, type));
    }
    const items: TagItem[] = rest.map(tag => ({ key: key(tag.tag_type, tag.tag_id), type: tag.tag_type, label: tag.label, examples: tag.examples }));
    const byKey = new Map(rest.map(tag => [key(tag.tag_type, tag.tag_id), tag]));

    log(`AI pass 1: search terms for ${items.length} tags`);
    const terms = new Map<string, string[]>();
    for (const outcome of await inBatches(items, options.expandBatch ?? 40, options.concurrency ?? 4, batch => expandTags(ai, batch))) {
      if (outcome.ok) for (const [itemKey, list] of outcome.value) terms.set(itemKey, list);
      else warnings.push(`search terms failed for ${outcome.batch.length} tags: ${outcome.error}`);
    }

    const choiceItems: ChoiceItem[] = [];
    for (const item of items) {
      const tag = byKey.get(item.key)!;
      const index = indexes.get(conceptTypeOf(tag.tag_type))!;
      const candidates = mergeCandidates(index, [tag.label, ...(terms.get(item.key) ?? [])], ambiguous.get(item.key) ?? []);
      if (candidates.length) choiceItems.push({ ...item, candidates });
      else aiStats.without_candidates++;
    }
    log(`AI pass 2: choices for ${choiceItems.length} tags`);
    const chosen: MapRow[] = [];
    for (const outcome of await inBatches(choiceItems, options.chooseBatch ?? 15, options.concurrency ?? 4, batch => chooseCandidates(ai, batch))) {
      if (!outcome.ok) {
        aiStats.failed += outcome.batch.length;
        warnings.push(`choices failed for ${outcome.batch.length} tags: ${outcome.error}`);
        continue;
      }
      for (const [itemKey, choice] of outcome.value.choices) {
        const tag = byKey.get(itemKey)!;
        chosen.push(row(tag, choice.concept_id, 'ai', choice.confidence, false));
        aiStats[choice.concept_id ? 'mapped' : 'none']++;
      }
      aiStats.failed += outcome.value.errors.length;
      warnings.push(...outcome.value.errors.slice(0, 20).map(error => `AI answer rejected: ${error}`));
    }
    aiStats.asked = choiceItems.length;
    if (chosen.length) await save(chosen);
    addUsage(usage, {
      calls: ai.usage.calls - before.calls, input_tokens: ai.usage.input_tokens - before.input_tokens,
      output_tokens: ai.usage.output_tokens - before.output_tokens, cost_usd: ai.usage.cost_usd - before.cost_usd,
    });
    log(`AI: ${JSON.stringify(aiStats)}`);
  }

  return {
    tags: tags.length,
    reviewed_rows: reviewed.length,
    to_map: todo.length,
    lexical: lexicalStats,
    ai: aiStats,
    warnings: warnings.slice(0, 200),
  };
}

/** Candidates from every search term, best score per concept, plus lookup's ambiguous concepts; at most 12. */
export function mergeCandidates(index: CandidateIndex, terms: string[], ambiguousIds: string[]): Candidate[] {
  const best = new Map<string, Candidate>();
  for (const term of terms) {
    for (const candidate of index.search(term, 8)) {
      const known = best.get(candidate.id);
      if (!known || candidate.score > known.score) best.set(candidate.id, candidate);
    }
  }
  for (const id of ambiguousIds) {
    const concept = index.concept(id);
    if (concept && !best.has(id)) best.set(id, { ...concept, score: 1, matched: 'ambiguous spelling' });
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = ranked.slice(0, 12);
  // Keep the best catalogue entries in view even when ESCO spellings score higher.
  for (const candidate of ranked.slice(12).filter(item => /^(tech|soft):/.test(item.id)).slice(0, 2)) top.push(candidate);
  return top;
}

async function preferredLabels(db: Connection, type: 'occupation' | 'skill', ids: string[]) {
  const table = type === 'occupation' ? 'radar_occupations' : 'radar_skills';
  const rows = (await db.query<{ id: string; label_en: string; labels: Record<string, string> }>(
    `SELECT id, label_en, labels FROM ${table} WHERE id = ANY($1::text[])`, [ids])).rows;
  return new Map(rows.map(item => [item.id, new Set([item.label_en, ...Object.values(item.labels ?? {})].map(label => normalize(label)))]));
}

/** Concepts whose spelling equals the given terms once spaces are removed ("Software-Entwickler" = "Softwareentwickler"). */
export async function compactMatches(db: Connection, type: 'occupation' | 'skill', compacts: string[]) {
  const map = new Map<string, { concept_id: string; origin: string }[]>();
  if (!compacts.length) return map;
  const rows = (await db.query<{ compact: string; concept_id: string; origin: string }>(
    `SELECT replace(a.alias_norm, ' ', '') AS compact, coalesce(s.canonical_id, a.concept_id) AS concept_id, a.origin
     FROM radar_aliases a LEFT JOIN radar_skills s ON a.concept_type = 'skill' AND s.id = a.concept_id
     WHERE a.concept_type = $1 AND replace(a.alias_norm, ' ', '') = ANY($2::text[])
       AND (s.id IS NULL OR s.kind <> 'language')`, [type, compacts])).rows;
  for (const item of rows) {
    if (!map.has(item.compact)) map.set(item.compact, []);
    map.get(item.compact)!.push({ concept_id: item.concept_id, origin: item.origin });
  }
  return map;
}

/** Frequent tags without a concept become open unmapped_tag issues; mapped or reviewed ones are closed. */
async function refreshUnmappedIssues(db: Connection) {
  const tags = await sourceTags(db);
  const maps = new Map((await db.query<{ tag_type: string; tag_id: string; concept_id: string | null; reviewed: boolean }>(
    "SELECT tag_type, tag_id, concept_id, reviewed FROM radar_source_tag_map WHERE source = 'x28'")).rows
    .map(item => [key(item.tag_type, item.tag_id), item]));
  const open = tags.filter(tag => {
    const mapped = maps.get(key(tag.tag_type, tag.tag_id));
    return tag.jobs >= FREQUENT_TAG_JOBS && !mapped?.concept_id && !mapped?.reviewed;
  });
  const fields = open.map(tag => `x28:${tag.tag_type}:${tag.tag_id}`);
  await db.query(
    `UPDATE radar_issues SET status = 'resolved', resolution = 'mapped or reviewed', resolved_at = now()
     WHERE kind = 'unmapped_tag' AND status = 'open' AND job_id IS NULL AND NOT (field = ANY($1::text[]))`, [fields]);
  if (open.length) {
    await db.query(
      `INSERT INTO radar_issues(job_id, kind, field, detail)
       SELECT NULL, 'unmapped_tag', field, detail FROM jsonb_to_recordset($1::jsonb) AS t(field text, detail jsonb)
       ON CONFLICT ((coalesce(job_id, '')), kind, (coalesce(field, ''))) WHERE status = 'open' DO UPDATE SET detail = excluded.detail`,
      [JSON.stringify(open.map((tag, index) => ({ field: fields[index], detail: { label: tag.label, jobs: tag.jobs } })))]);
  }
  return open.length;
}
