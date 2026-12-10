// ESCO sync (docs/mvp-plan.md §4.1, docs/data-model.md §2). Pages through the occupation and skill schemes,
// lists every concept URI through the search index, fetches what the pages missed, then writes ISCO groups,
// skills, occupations, occupation-skill links and ESCO aliases in one transaction. Re-running is safe:
// rows are upserted by id and ESCO aliases are rebuilt.

import type { Connection } from '../data/db';
import { escoId, iscoCode } from '../domain/ids';
import type { SkillKind } from '../domain/vocabulary';
import { activeRun, finishRun, startRun } from '../pipeline/runs';
import { bulkInsert } from '../pipeline/sql';
import { links, type EscoClient, type EscoFailure, type EscoKind, type EscoRecord } from './esco-client';
import { normalize } from './normalize';

export const SYNC_LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
const conceptUri = /^http:\/\/data\.europa\.eu\/esco\/(occupation|skill)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const iscoUri = /^http:\/\/data\.europa\.eu\/esco\/isco\/C\d{1,4}$/;
const iscoUriFor = (code: string) => `http://data.europa.eu/esco/isco/C${code}`;

type Labels = Record<string, string>;
type AltLabels = Record<string, string[]>;
type Occupation = {
  id: string; uri: string; esco_code: string | null; isco_code: string | null; label_en: string; labels: Labels;
  alt_labels: AltLabels; description_en: string | null; status: string | null; essential: string[]; optional: string[];
};
type IscoGroup = { code: string; level: number; parent_code: string | null; label_en: string; labels: Labels; placeholder?: boolean };
type Skill = {
  id: string; uri: string; label_en: string; labels: Labels; alt_labels: AltLabels; skill_type: string | null;
  reuse_level: string | null; kind: SkillKind; status: string | null;
  /** Only for the sync report; not stored. */
  schemes: string[];
};

export type EscoSyncOptions = {
  pageSize?: number;
  searchPageSize?: number;
  /** URIs fetched per request when filling gaps. */
  batchSize?: number;
  log?: (message: string) => void;
  progress?: (stats: Record<string, unknown>) => Promise<void>;
};

export type EscoSyncReport = {
  version: string;
  counts: { iscoGroups: number; occupations: number; skills: number; occupationSkills: number; aliases: number };
  expected: { occupations: number | null; skills: number | null };
  skipped: { skillGroups: number; iscoPlaceholders: string[]; occupationSkillLinksToUnknownSkills: number };
  /** Pages that failed; their records were fetched one by one afterwards. */
  failedPages: number;
  /** Records only /resource/concept returned: labels and schemes, but no skill type, reuse level or skill links. */
  partial: string[];
  kinds: Record<string, number>;
  skillTypes: Record<string, number>;
  reuseLevels: Record<string, number>;
  schemes: Record<string, number>;
  failures: EscoFailure[];
  requests: number;
};

const pick = (values: Record<string, string> | undefined): Labels =>
  Object.fromEntries(SYNC_LANGUAGES.flatMap(lang => values?.[lang]?.trim() ? [[lang, values[lang].trim()]] : []));
const pickAlt = (values: Record<string, string[]> | undefined): AltLabels =>
  Object.fromEntries(SYNC_LANGUAGES.flatMap(lang => {
    const list = [...new Set((values?.[lang] ?? []).map(value => value.trim()).filter(Boolean))];
    return list.length ? [[lang, list]] : [];
  }));
const lastSegment = (uri: string) => uri.split('/').pop() ?? uri;
const count = (map: Record<string, number>, key: string) => { map[key] = (map[key] ?? 0) + 1; };

/** ESCO transversal skills are soft; language skills are their own kind; everything else is hard (§2). */
export function skillKind(reuseLevel: string | null, schemes: string[]): SkillKind {
  if (schemes.some(uri => /language/i.test(lastSegment(uri)))) return 'language';
  if (reuseLevel === 'transversal') return 'soft';
  return 'hard';
}

export async function syncEsco(db: Connection, client: EscoClient, options: EscoSyncOptions = {}): Promise<EscoSyncReport> {
  const pageSize = options.pageSize ?? 100;
  const searchPageSize = options.searchPageSize ?? 100;
  const batchSize = options.batchSize ?? 20;
  const log = options.log ?? (() => undefined);
  const failures: EscoFailure[] = [];
  const occupations = new Map<string, Occupation>();
  const iscoGroups = new Map<string, IscoGroup>();
  const skills = new Map<string, Skill>();
  const report: EscoSyncReport = {
    version: `ESCO API, synced ${new Date().toISOString().slice(0, 10)}`,
    counts: { iscoGroups: 0, occupations: 0, skills: 0, occupationSkills: 0, aliases: 0 },
    expected: { occupations: null, skills: null },
    skipped: { skillGroups: 0, iscoPlaceholders: [], occupationSkillLinksToUnknownSkills: 0 }, failedPages: 0, partial: [],
    kinds: {}, skillTypes: {}, reuseLevels: {}, schemes: {}, failures, requests: 0,
  };
  const skillGroups = new Set<string>();

  function accept(record: EscoRecord) {
    const labels = pick(record.preferredLabel);
    const label_en = labels.en ?? Object.values(labels)[0] ?? record.uri;
    if (iscoUri.test(record.uri)) {
      const code = iscoCode(record.uri);
      iscoGroups.set(code, { code, level: code.length, parent_code: code.length > 1 ? code.slice(0, -1) : null, label_en, labels });
    } else if (conceptUri.test(record.uri) && record.uri.includes('/occupation/')) {
      const isco = links(record, 'broaderIscoGroup').map(link => link.uri).find(uri => iscoUri.test(uri));
      // The concept fallback has no ISCO link; the ESCO code starts with the ISCO unit group (2512.4 → 2512).
      const iscoFromCode = record.code?.match(/^(\d{4})(\.|$)/)?.[1] ?? null;
      occupations.set(record.uri, {
        id: escoId(record.uri), uri: record.uri, esco_code: record.code ?? null, isco_code: isco ? iscoCode(isco) : iscoFromCode,
        label_en, labels, alt_labels: pickAlt(record.alternativeLabel), description_en: record.description?.en?.literal ?? null,
        status: record.status ?? null,
        essential: links(record, 'hasEssentialSkill').map(link => link.uri),
        optional: links(record, 'hasOptionalSkill').map(link => link.uri),
      });
    } else if (conceptUri.test(record.uri) && record.uri.includes('/skill/')) {
      const types = links(record, 'hasSkillType').map(link => lastSegment(link.uri)).sort();
      const reuse = links(record, 'hasReuseLevel').map(link => lastSegment(link.uri))[0] ?? null;
      const schemes = links(record, 'isInScheme').map(link => link.uri);
      skills.set(record.uri, {
        id: escoId(record.uri), uri: record.uri, label_en, labels, alt_labels: pickAlt(record.alternativeLabel),
        skill_type: types.length ? types.join('+') : null, reuse_level: reuse, kind: skillKind(reuse, schemes),
        status: record.status ?? null, schemes: schemes.map(lastSegment),
      });
    } else if (record.uri.includes('/skill/')) skillGroups.add(record.uri);
  }

  async function page(kind: EscoKind) {
    let total: number | null = null;
    for (let index = 0; total === null ? index < 3 : index * pageSize < total; index++) {
      const result = await client.page(kind, index, pageSize);
      if (!result.ok) {
        // Not a failure of its own: step 2 fetches the records of this page one by one.
        report.failedPages++;
        log(`${kind} page ${index + 1}: HTTP ${result.failure.status} ${result.failure.message}`);
        continue;
      }
      total ??= result.value.total;
      result.value.records.forEach(accept);
      const pages = Math.ceil(total / pageSize);
      log(`${kind} page ${index + 1}/${pages}: ${result.value.records.length} records`);
      await options.progress?.({ phase: `${kind} pages`, page: index + 1, pages });
    }
  }

  async function listUris(kind: EscoKind) {
    const uris = new Set<string>();
    let total: number | null = null;
    for (let index = 0; total === null ? index < 3 : index * searchPageSize < total; index++) {
      const result = await client.searchUris(kind, index, searchPageSize);
      if (!result.ok) { failures.push(result.failure); continue; }
      total ??= result.value.total;
      result.value.uris.forEach(uri => uris.add(uri));
    }
    log(`${kind} index: ${uris.size} URIs (search total ${total ?? 'unknown'})`);
    return { uris, total };
  }

  async function fetchMissing(kind: EscoKind, uris: string[]) {
    for (let start = 0; start < uris.length; start += batchSize) {
      const batch = uris.slice(start, start + batchSize);
      const result = await client.byUris(kind, batch);
      if (result.ok) { result.value.forEach(accept); continue; }
      // One bad record fails the whole request: retry one by one to isolate it, then fall back to the
      // generic concept resource, which still returns the labels.
      for (const uri of batch) {
        const single = await client.byUris(kind, [uri]);
        if (single.ok) { single.value.forEach(accept); continue; }
        const fallback = await client.concept(uri);
        if (fallback.ok && fallback.value) {
          accept(fallback.value);
          report.partial.push(uri);
        } else failures.push({ ...single.failure, request: `${single.failure.request} ${uri}` });
      }
    }
    await options.progress?.({ phase: `${kind} gaps`, fetched: uris.length });
  }

  // 1. Page through both schemes.
  await page('skill');
  await page('occupation');

  // 2. Fill the gaps left by failing pages, using the search index as the list of concepts.
  for (const kind of ['skill', 'occupation'] as const) {
    const { uris, total } = await listUris(kind);
    report.expected[kind === 'skill' ? 'skills' : 'occupations'] = total;
    const have = kind === 'skill' ? skills : occupations;
    const missing = [...uris].filter(uri => conceptUri.test(uri) && !have.has(uri));
    log(`${kind}: ${missing.length} missing after paging`);
    await fetchMissing(kind, missing);
  }

  // 3. ISCO groups referenced by occupations, and the ancestors of every group, must exist before the
  // occupations and their children.
  const neededIsco = new Set<string>();
  for (const start of [...[...occupations.values()].map(item => item.isco_code ?? ''), ...iscoGroups.keys()]) {
    for (let code = start; code; code = code.slice(0, -1)) neededIsco.add(code);
  }
  const missingIsco = [...neededIsco].filter(code => !iscoGroups.has(code));
  if (missingIsco.length) await fetchMissing('occupation', missingIsco.map(iscoUriFor));
  for (const code of [...neededIsco].filter(code => !iscoGroups.has(code))) {
    iscoGroups.set(code, { code, level: code.length, parent_code: code.length > 1 ? code.slice(0, -1) : null, label_en: `ISCO ${code}`, labels: {}, placeholder: true });
    report.skipped.iscoPlaceholders.push(code);
  }

  // 4. Write everything in one transaction.
  report.skipped.skillGroups = skillGroups.size;
  report.requests = client.requests;
  for (const skill of skills.values()) {
    count(report.kinds, skill.kind);
    count(report.skillTypes, skill.skill_type ?? 'none');
    count(report.reuseLevels, skill.reuse_level ?? 'none');
    skill.schemes.forEach(scheme => count(report.schemes, scheme));
  }
  const skillIds = new Map([...skills.values()].map(skill => [skill.uri, skill.id]));
  const pairs: { occupation_id: string; skill_id: string; relation: string }[] = [];
  for (const occupation of occupations.values()) {
    const relation = new Map<string, string>();
    for (const uri of occupation.optional) relation.set(uri, 'optional');
    for (const uri of occupation.essential) relation.set(uri, 'essential');
    for (const [uri, kind] of relation) {
      const skill_id = skillIds.get(uri);
      if (skill_id) pairs.push({ occupation_id: occupation.id, skill_id, relation: kind });
      else report.skipped.occupationSkillLinksToUnknownSkills++;
    }
  }
  const aliases = new Map<string, Record<string, unknown>>();
  const addAliases = (concept_type: string, concept_id: string, labels: Labels, alt: AltLabels) => {
    for (const lang of SYNC_LANGUAGES) {
      for (const alias of [labels[lang], ...(alt[lang] ?? [])]) {
        const alias_norm = alias ? normalize(alias) : '';
        const key = `${concept_type}|${alias_norm}|${concept_id}`;
        if (alias_norm && !aliases.has(key)) aliases.set(key, { concept_type, concept_id, alias, alias_norm, lang, origin: 'esco', reviewed: true });
      }
    }
  };
  for (const occupation of occupations.values()) addAliases('occupation', occupation.id, occupation.labels, occupation.alt_labels);
  for (const skill of skills.values()) addAliases('skill', skill.id, skill.labels, skill.alt_labels);

  await options.progress?.({ phase: 'writing' });
  await db.transaction(async tx => {
    const version = (await tx.query<{ id: number }>(
      "INSERT INTO radar_taxonomy_versions(source,version) VALUES('esco',$1) RETURNING id", [report.version])).rows[0].id;
    const isco = [...iscoGroups.values()].sort((a, b) => a.level - b.level);
    report.counts.iscoGroups = await bulkInsert(tx, 'radar_isco_groups',
      [['code', 'text'], ['level', 'smallint'], ['parent_code', 'text'], ['label_en', 'text'], ['labels', 'jsonb']], isco, { conflict: ['code'] });
    report.counts.skills = await bulkInsert(tx, 'radar_skills',
      [['id', 'text'], ['uri', 'text'], ['origin', 'text'], ['label_en', 'text'], ['labels', 'jsonb'], ['alt_labels', 'jsonb'],
        ['skill_type', 'text'], ['reuse_level', 'text'], ['kind', 'text'], ['status', 'text'], ['taxonomy_version_id', 'integer']],
      [...skills.values()].map(skill => ({ ...skill, origin: 'esco', taxonomy_version_id: version })),
      // kind stays as it is on re-sync: the catalogue loader may have overridden it.
      { conflict: ['id'], update: ['uri', 'label_en', 'labels', 'alt_labels', 'skill_type', 'reuse_level', 'status', 'taxonomy_version_id'] });
    report.counts.occupations = await bulkInsert(tx, 'radar_occupations',
      [['id', 'text'], ['uri', 'text'], ['esco_code', 'text'], ['isco_code', 'text'], ['label_en', 'text'], ['labels', 'jsonb'],
        ['alt_labels', 'jsonb'], ['description_en', 'text'], ['status', 'text'], ['taxonomy_version_id', 'integer']],
      [...occupations.values()].map(occupation => ({ ...occupation, taxonomy_version_id: version })), { conflict: ['id'] });
    await tx.query('DELETE FROM radar_occupation_skills WHERE occupation_id = ANY($1::text[])', [[...occupations.values()].map(item => item.id)]);
    report.counts.occupationSkills = await bulkInsert(tx, 'radar_occupation_skills',
      [['occupation_id', 'text'], ['skill_id', 'text'], ['relation', 'text']], pairs, { conflict: ['occupation_id', 'skill_id'], update: [] });
    await tx.query("DELETE FROM radar_aliases WHERE origin='esco' AND concept_type IN ('occupation','skill')");
    report.counts.aliases = await bulkInsert(tx, 'radar_aliases',
      [['concept_type', 'text'], ['concept_id', 'text'], ['alias', 'text'], ['alias_norm', 'text'], ['lang', 'text'], ['origin', 'text'], ['reviewed', 'boolean']],
      [...aliases.values()], { conflict: ['concept_type', 'alias_norm', 'concept_id'], update: [], batchSize: 2000 });
    await tx.query('UPDATE radar_taxonomy_versions SET stats=$2, failures=$3 WHERE id=$1',
      [version, JSON.stringify({ ...report, failures: undefined }), JSON.stringify(failures)]);
  });
  log(`written: ${JSON.stringify(report.counts)}; ${failures.length} failures`);
  return report;
}

/** Runs the sync as a pipeline run, refusing to start while another ESCO sync is running. */
export async function runEscoSync(db: Connection, client: EscoClient, options: EscoSyncOptions = {}) {
  if (await activeRun(db, 'sync', 'esco')) throw new Error('An ESCO sync is already running.');
  const runId = await startRun(db, 'sync', 'esco', 'ESCO API');
  try {
    const report = await syncEsco(db, client, {
      ...options,
      progress: async stats => {
        await db.query('UPDATE radar_pipeline_runs SET stats=$2 WHERE id=$1', [runId, JSON.stringify(stats)]);
        await options.progress?.(stats);
      },
    });
    await finishRun(db, runId, 'ok', { ...report, failures: undefined }, report.failures);
    return { runId, report };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}
