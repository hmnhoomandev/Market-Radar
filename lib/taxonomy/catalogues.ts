// Our own reference data from config/*.csv (docs/data-model.md §2): code lists, the technology and soft-skill
// catalogues, implications, role families, agencies and the x28 industry map. The files in Git are the truth:
// loading replaces what they describe and leaves ESCO data alone, except for linking ESCO skills to the
// catalogues (canonical_id), deciding which ESCO transversal skills are soft, and placing uncovered ESCO hard
// skills under "Other professional skills".

import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Connection } from '../data/db';
import { activeRun, finishRun, startRun } from '../pipeline/runs';
import { bulkInsert } from '../pipeline/sql';
import { listCell, parseCsv } from './csv';
import { SkillGraph } from './implications';
import { normalize } from './normalize';

type Row = Record<string, string>;
export type Catalogues = {
  regions: Row[]; cantons: Row[]; languages: Row[]; cefr: Row[]; education: Row[]; nogas: Row[];
  x28Industries: Row[]; agencies: Row[]; agencyPhrases: Row[]; tech: Row[]; softSkills: Row[]; implications: Row[];
  roleFamilies: Row[]; roleFamilyMembers: Row[];
};
export type CatalogueCheck = { errors: string[]; warnings: string[] };

const files: Record<keyof Catalogues, string> = {
  regions: 'regions.csv', cantons: 'cantons.csv', languages: 'languages.csv', cefr: 'cefr-levels.csv',
  education: 'education-levels.csv', nogas: 'nogas.csv', x28Industries: 'x28-industries.csv', agencies: 'agencies.csv',
  agencyPhrases: 'agency-phrases.csv', tech: 'tech-skills.csv', softSkills: 'soft-skills.csv', implications: 'skill-implications.csv',
  roleFamilies: 'role-families.csv', roleFamilyMembers: 'role-family-members.csv',
};
export const OTHER_PROFESSIONAL = 'tech:cat-other-professional';
const slug = /^[a-z0-9][a-z0-9-]*$/;
const techId = (id: string) => `tech:${id}`;
const softId = (id: string) => `soft:${id}`;
const familyId = (id: string) => `rf:${id}`;
const labels = (row: Row) => Object.fromEntries(['de', 'fr', 'it', 'en'].flatMap(lang => row[`label_${lang}`] ? [[lang, row[`label_${lang}`]]] : []));

export async function readCatalogues(directory = resolve('config')): Promise<Catalogues> {
  const entries = await Promise.all(Object.entries(files).map(async ([key, file]) => {
    const text = await readFile(join(directory, file), 'utf8').catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && key === 'roleFamilyMembers') return 'family,esco_uri,isco_code,label,note\n';
      throw error;
    });
    try { return [key, parseCsv(text)]; } catch (error) { throw new Error(`${file}: ${(error as Error).message}`); }
  }));
  return Object.fromEntries(entries) as Catalogues;
}

/** Checks that need no database. ESCO references are checked by loadCatalogues. */
export function checkCatalogues(config: Catalogues): CatalogueCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const unique = (name: string, values: string[]) => {
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value)) errors.push(`${name}: "${value}" appears twice`);
      seen.add(value);
    }
    return seen;
  };

  // Code lists.
  const regions = unique('regions.csv code', config.regions.map(row => row.code));
  unique('cantons.csv code', config.cantons.map(row => row.code));
  for (const row of config.cantons) if (row.region && !regions.has(row.region)) errors.push(`cantons.csv ${row.code}: unknown region ${row.region}`);
  unique('languages.csv code', config.languages.map(row => row.code));
  unique('cefr-levels.csv code', config.cefr.map(row => row.code));
  unique('education-levels.csv id', config.education.map(row => row.id));
  const nogas = unique('nogas.csv code', config.nogas.map(row => row.code));
  unique('x28-industries.csv x28_id', config.x28Industries.map(row => row.x28_id));
  for (const row of config.x28Industries) if (!nogas.has(row.noga)) errors.push(`x28-industries.csv ${row.x28_id}: unknown NOGA section ${row.noga}`);

  // Technology catalogue.
  const tech = new Map(config.tech.map(row => [row.id, row]));
  unique('tech-skills.csv id', config.tech.map(row => row.id));
  for (const row of config.tech) {
    if (!slug.test(row.id)) errors.push(`tech-skills.csv: invalid id "${row.id}"`);
    const parent = row.parent ? tech.get(row.parent) : undefined;
    if (row.level === 'category' && row.parent) errors.push(`tech-skills.csv ${row.id}: a category has no parent`);
    else if (row.level === 'skill' && parent?.level !== 'category') errors.push(`tech-skills.csv ${row.id}: a skill needs a category as parent`);
    else if (row.level === 'tool' && parent?.level !== 'skill') errors.push(`tech-skills.csv ${row.id}: a tool needs a skill as parent`);
    else if (!['category', 'skill', 'tool'].includes(row.level)) errors.push(`tech-skills.csv ${row.id}: unknown level "${row.level}"`);
  }
  if (!tech.has(OTHER_PROFESSIONAL.slice(5))) errors.push(`tech-skills.csv: the category ${OTHER_PROFESSIONAL.slice(5)} is required`);
  unique('soft-skills.csv id', config.softSkills.map(row => row.id));
  for (const row of config.softSkills) {
    if (!slug.test(row.id)) errors.push(`soft-skills.csv: invalid id "${row.id}"`);
    if (!row.label_en || !row.label_de) errors.push(`soft-skills.csv ${row.id}: label_en and label_de are required`);
  }
  unique('tech-skills.csv and soft-skills.csv esco_uri', [...config.tech, ...config.softSkills].map(row => row.esco_uri).filter(Boolean));

  const nodes = config.tech.map(row => ({ id: row.id, parent_id: row.parent || null }));
  const tree = new SkillGraph(nodes);
  const edges = config.implications.map(row => ({ skill_id: row.skill_id, implies_skill_id: row.implies }));
  for (const edge of edges) {
    const from = tech.get(edge.skill_id);
    const to = tech.get(edge.implies_skill_id);
    if (!from || !to) errors.push(`skill-implications.csv: unknown id in ${edge.skill_id} → ${edge.implies_skill_id}`);
    else if (to.level === 'tool') errors.push(`skill-implications.csv ${edge.skill_id} → ${edge.implies_skill_id}: tools are never inferred`);
    else if (tree.ancestors(edge.skill_id).has(edge.implies_skill_id)) warnings.push(`skill-implications.csv ${edge.skill_id} → ${edge.implies_skill_id}: already implied by the tree`);
  }
  const cycle = new SkillGraph(nodes, edges).findCycle();
  if (cycle) errors.push(`tech-skills.csv and skill-implications.csv form a cycle: ${cycle.join(' → ')}`);

  // The same spelling for two catalogue concepts makes lookups ambiguous.
  const spellings = new Map<string, Set<string>>();
  const spell = (id: string, values: string[]) => {
    for (const alias of values.filter(Boolean)) {
      const norm = normalize(alias);
      if (!spellings.has(norm)) spellings.set(norm, new Set());
      spellings.get(norm)!.add(id);
    }
  };
  for (const row of config.tech) spell(row.id, [row.label_en, row.label_de, ...listCell(row.aliases)]);
  for (const row of config.softSkills) spell(softId(row.id), [row.label_en, row.label_de, row.label_fr, row.label_it, ...listCell(row.aliases)]);
  for (const [norm, ids] of spellings) if (ids.size > 1) warnings.push(`tech-skills.csv / soft-skills.csv: "${norm}" names ${[...ids].join(' and ')}`);

  // Role families.
  const families = new Map(config.roleFamilies.map(row => [row.id, row]));
  unique('role-families.csv id', config.roleFamilies.map(row => row.id));
  for (const id of ['other-it', 'non-it']) if (families.get(id)?.catch_all !== 'true') errors.push(`role-families.csv: ${id} must exist as a catch-all family`);
  for (const row of config.roleFamilies) {
    for (const parent of listCell(row.refines)) {
      const target = families.get(parent);
      if (!target || parent === row.id) errors.push(`role-families.csv ${row.id}: refines unknown family "${parent}"`);
      else if (target.catch_all === 'true' || row.catch_all === 'true') errors.push(`role-families.csv ${row.id}: catch-all families neither refine nor are refined`);
    }
  }
  unique('role-family-members.csv esco_uri', config.roleFamilyMembers.map(row => row.esco_uri).filter(Boolean));
  unique('role-family-members.csv isco_code', config.roleFamilyMembers.map(row => row.isco_code).filter(Boolean));
  for (const row of config.roleFamilyMembers) {
    if (!families.has(row.family)) errors.push(`role-family-members.csv: unknown family "${row.family}"`);
    if (Boolean(row.esco_uri) === Boolean(row.isco_code)) errors.push(`role-family-members.csv ${row.family} ${row.label}: give either esco_uri or isco_code`);
  }
  return { errors, warnings };
}

export type CatalogueReport = { counts: Record<string, number>; warnings: string[] };

export async function loadCatalogues(db: Connection, config: Catalogues): Promise<CatalogueReport> {
  const check = checkCatalogues(config);
  if (check.errors.length) throw new Error(`Catalogue errors:\n- ${check.errors.join('\n- ')}`);
  const warnings = [...check.warnings];
  const counts: Record<string, number> = {};

  return db.transaction(async tx => {
    const escoOccupations = (await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_occupations')).rows[0].n;
    const version = (await tx.query<{ id: number }>(
      "INSERT INTO radar_taxonomy_versions(source,version) VALUES('radar',$1) RETURNING id", [`config, loaded ${new Date().toISOString().slice(0, 10)}`])).rows[0].id;
    const upsert = (table: string, columns: [string, string][], rows: Record<string, unknown>[], key: string[]) =>
      bulkInsert(tx, table, columns, rows, { conflict: key });

    counts.regions = await upsert('radar_regions', [['code', 'text'], ['label', 'text'], ['labels', 'jsonb']],
      config.regions.map(row => ({ code: row.code, label: row.label_en, labels: labels(row) })), ['code']);
    counts.cantons = await upsert('radar_cantons',
      [['code', 'text'], ['bfs_number', 'smallint'], ['label', 'text'], ['labels', 'jsonb'], ['region_code', 'text'], ['country', 'text']],
      config.cantons.map(row => ({ code: row.code, bfs_number: row.bfs_number ? Number(row.bfs_number) : null, label: row.label,
        labels: labels(row), region_code: row.region || null, country: row.country })), ['code']);
    counts.languages = await upsert('radar_languages', [['code', 'text'], ['label_en', 'text'], ['labels', 'jsonb']],
      config.languages.map(row => ({ code: row.code, label_en: row.label_en, labels: labels(row) })), ['code']);
    counts.cefrLevels = await upsert('radar_cefr_levels', [['code', 'text'], ['rank', 'smallint']],
      config.cefr.map(row => ({ code: row.code, rank: Number(row.rank) })), ['code']);
    await tx.query('UPDATE radar_education_levels SET rank = -1000 - rank'); // free the unique ranks before reordering
    counts.educationLevels = await upsert('radar_education_levels',
      [['id', 'text'], ['label_en', 'text'], ['labels', 'jsonb'], ['isced', 'text'], ['rank', 'smallint'], ['bucket', 'text']],
      config.education.map(row => ({ id: row.id, label_en: row.label_en, labels: labels(row), isced: row.isced || null, rank: Number(row.rank), bucket: row.bucket })), ['id']);
    counts.industries = await upsert('radar_industries', [['code', 'text'], ['label_en', 'text'], ['labels', 'jsonb']],
      config.nogas.map(row => ({ code: row.code, label_en: row.label_en, labels: labels(row) })), ['code']);

    await tx.query('DELETE FROM radar_agencies');
    counts.agencies = await bulkInsert(tx, 'radar_agencies', [['id', 'text'], ['name', 'text'], ['name_norm', 'text']],
      config.agencies.map(row => ({ id: normalize(row.name).replace(/ /g, '-'), name: row.name, name_norm: normalize(row.name) })));
    await tx.query('DELETE FROM radar_agency_phrases');
    counts.agencyPhrases = await bulkInsert(tx, 'radar_agency_phrases', [['phrase_norm', 'text'], ['phrase', 'text'], ['lang', 'text']],
      config.agencyPhrases.map(row => ({ phrase_norm: normalize(row.phrase), phrase: row.phrase, lang: row.lang || null })),
      { conflict: ['phrase_norm'], update: [] });

    // Technology catalogue. Parents are deferred foreign keys, so the order of rows does not matter.
    counts.techSkills = await upsert('radar_skills',
      [['id', 'text'], ['origin', 'text'], ['label_en', 'text'], ['labels', 'jsonb'], ['alt_labels', 'jsonb'], ['kind', 'text'],
        ['level', 'text'], ['parent_id', 'text'], ['taxonomy_version_id', 'integer']],
      config.tech.map(row => ({
        id: techId(row.id), origin: 'radar', label_en: row.label_en,
        labels: Object.fromEntries([['en', row.label_en], ...(row.label_de ? [['de', row.label_de]] : [])]),
        // Aliases mix languages: "und" is the BCP 47 code for an undetermined language.
        alt_labels: { und: listCell(row.aliases) }, kind: 'hard', level: row.level,
        parent_id: row.parent ? techId(row.parent) : null, taxonomy_version_id: version,
      })), ['id']);
    counts.softSkills = await upsert('radar_skills',
      [['id', 'text'], ['origin', 'text'], ['label_en', 'text'], ['labels', 'jsonb'], ['alt_labels', 'jsonb'], ['kind', 'text'],
        ['level', 'text'], ['parent_id', 'text'], ['taxonomy_version_id', 'integer']],
      config.softSkills.map(row => ({
        id: softId(row.id), origin: 'radar', label_en: row.label_en, labels: labels(row),
        alt_labels: { und: listCell(row.aliases) }, kind: 'soft', level: null, parent_id: null, taxonomy_version_id: version,
      })), ['id']);
    const stale = (await tx.query<{ id: string }>("SELECT id FROM radar_skills WHERE (id LIKE 'tech:%' OR id LIKE 'soft:%') AND NOT (id = ANY($1::text[]))",
      [[...config.tech.map(row => techId(row.id)), ...config.softSkills.map(row => softId(row.id))]])).rows.map(row => row.id);
    if (stale.length) warnings.push(`catalogue entries no longer in tech-skills.csv or soft-skills.csv (kept, review them): ${stale.join(', ')}`);
    await tx.query('DELETE FROM radar_skill_implications');
    counts.implications = await bulkInsert(tx, 'radar_skill_implications', [['skill_id', 'text'], ['implies_skill_id', 'text']],
      config.implications.map(row => ({ skill_id: techId(row.skill_id), implies_skill_id: techId(row.implies) })),
      { conflict: ['skill_id', 'implies_skill_id'], update: [] });

    // Links from ESCO skills to the catalogues, and the home of uncovered ESCO hard skills.
    await tx.query("UPDATE radar_skills SET canonical_id = NULL WHERE origin = 'esco' AND (canonical_id LIKE 'tech:%' OR canonical_id LIKE 'soft:%')");
    const links = [...config.tech.map(row => ({ esco_uri: row.esco_uri, target: techId(row.id) })),
      ...config.softSkills.map(row => ({ esco_uri: row.esco_uri, target: softId(row.id) }))].filter(row => row.esco_uri);
    const known = new Set((await tx.query<{ uri: string }>('SELECT uri FROM radar_skills WHERE uri = ANY($1::text[])',
      [links.map(row => row.esco_uri)])).rows.map(row => row.uri));
    const missingLinks = links.filter(row => !known.has(row.esco_uri));
    if (missingLinks.length) {
      const message = `tech-skills.csv / soft-skills.csv: ESCO skills not found for ${missingLinks.map(row => row.target).join(', ')}`;
      if (escoOccupations) throw new Error(message);
      warnings.push(`${message} (ESCO is not synced yet)`);
    }
    counts.escoLinks = 0;
    for (const row of links.filter(row => known.has(row.esco_uri))) {
      await tx.query('UPDATE radar_skills SET canonical_id = $2 WHERE uri = $1', [row.esco_uri, row.target]);
      counts.escoLinks++;
    }
    // ESCO transversal skills are soft only when our soft-skill catalogue covers them. The rest are mostly digital
    // skills ("use databases", "computer programming") and count as hard. Language skills keep their kind.
    counts.escoTransversalSoft = (await tx.query<{ n: number }>(
      `WITH changed AS (UPDATE radar_skills SET kind = CASE WHEN canonical_id LIKE 'soft:%' THEN 'soft' ELSE 'hard' END
         WHERE origin = 'esco' AND reuse_level = 'transversal' AND kind IN ('soft', 'hard') RETURNING kind)
       SELECT count(*) FILTER (WHERE kind = 'soft')::int AS n FROM changed`)).rows[0].n;
    await tx.query(`UPDATE radar_skills SET level = NULL, parent_id = NULL WHERE origin = 'esco' AND (canonical_id IS NOT NULL OR kind <> 'hard')`);
    counts.escoOtherProfessional = (await tx.query<{ n: number }>(
      `WITH placed AS (UPDATE radar_skills SET level = 'skill', parent_id = $1
         WHERE origin = 'esco' AND kind = 'hard' AND canonical_id IS NULL RETURNING 1) SELECT count(*)::int AS n FROM placed`,
      [OTHER_PROFESSIONAL])).rows[0].n;

    // Role families and their members.
    counts.roleFamilies = await upsert('radar_role_family_catalog',
      [['id', 'text'], ['label_en', 'text'], ['sort', 'integer'], ['is_it', 'boolean'], ['catch_all', 'boolean'], ['refines', 'text[]']],
      config.roleFamilies.map(row => ({ id: familyId(row.id), label_en: row.label_en, sort: Number(row.sort), is_it: row.is_it === 'true',
        catch_all: row.catch_all === 'true', refines: listCell(row.refines).map(familyId) })), ['id']);
    await tx.query('DELETE FROM radar_role_family_members');
    const members = config.roleFamilyMembers;
    if (members.length && !escoOccupations) {
      warnings.push('role-family-members.csv not loaded: ESCO is not synced yet');
      counts.roleFamilyMembers = 0;
    } else {
      const occupationIds = new Map((await tx.query<{ uri: string; id: string }>('SELECT uri,id FROM radar_occupations WHERE uri = ANY($1::text[])',
        [members.map(row => row.esco_uri).filter(Boolean)])).rows.map(row => [row.uri, row.id]));
      const iscoCodes = new Set((await tx.query<{ code: string }>('SELECT code FROM radar_isco_groups')).rows.map(row => row.code));
      const unknown = members.filter(row => row.esco_uri ? !occupationIds.has(row.esco_uri) : !iscoCodes.has(row.isco_code));
      if (unknown.length) throw new Error(`role-family-members.csv: not in ESCO: ${unknown.map(row => row.esco_uri || row.isco_code).join(', ')}`);
      counts.roleFamilyMembers = await bulkInsert(tx, 'radar_role_family_members', [['family_id', 'text'], ['occupation_id', 'text'], ['isco_code', 'text']],
        members.map(row => ({ family_id: familyId(row.family), occupation_id: row.esco_uri ? occupationIds.get(row.esco_uri) : null, isco_code: row.isco_code || null })));
    }

    // x28 industries → NOGA sections, as reviewed manual mappings.
    await tx.query("DELETE FROM radar_source_tag_map WHERE source = 'x28' AND tag_type = 'INDUSTRY' AND method = 'manual'");
    counts.x28Industries = await bulkInsert(tx, 'radar_source_tag_map',
      [['source', 'text'], ['tag_type', 'text'], ['tag_id', 'text'], ['tag_label', 'text'], ['concept_type', 'text'], ['concept_id', 'text'],
        ['method', 'text'], ['confidence', 'real'], ['reviewed', 'boolean'], ['taxonomy_version_id', 'integer']],
      config.x28Industries.map(row => ({ source: 'x28', tag_type: 'INDUSTRY', tag_id: row.x28_id, tag_label: row.x28_name, concept_type: 'industry',
        concept_id: row.noga, method: 'manual', confidence: 1, reviewed: true, taxonomy_version_id: version })), { conflict: ['source', 'tag_type', 'tag_id'] });

    // Aliases of our own concepts.
    const aliases = new Map<string, Record<string, unknown>>();
    const add = (concept_type: string, concept_id: string, values: (string | undefined)[], lang: string | null = null) => {
      for (const alias of values) {
        const alias_norm = alias ? normalize(alias) : '';
        const key = `${concept_type}|${alias_norm}|${concept_id}`;
        if (alias_norm && !aliases.has(key)) aliases.set(key, { concept_type, concept_id, alias, alias_norm, lang, origin: 'radar', reviewed: true });
      }
    };
    for (const row of config.tech) add('skill', techId(row.id), [row.label_en, row.label_de, ...listCell(row.aliases)]);
    for (const row of config.softSkills) {
      for (const lang of ['en', 'de', 'fr', 'it']) add('skill', softId(row.id), [row[`label_${lang}`]], lang);
      add('skill', softId(row.id), listCell(row.aliases));
    }
    for (const row of config.languages) {
      for (const lang of ['en', 'de', 'fr', 'it']) add('language', row.code, [row[`label_${lang}`]], lang);
      add('language', row.code, listCell(row.aliases));
    }
    for (const row of config.education) {
      for (const lang of ['en', 'de', 'fr', 'it']) add('education', row.id, [row[`label_${lang}`]], lang);
      add('education', row.id, listCell(row.aliases));
    }
    for (const row of config.nogas) for (const lang of ['en', 'de', 'fr', 'it']) add('industry', row.code, [row[`label_${lang}`]], lang);
    await tx.query("DELETE FROM radar_aliases WHERE origin = 'radar'");
    counts.aliases = await bulkInsert(tx, 'radar_aliases',
      [['concept_type', 'text'], ['concept_id', 'text'], ['alias', 'text'], ['alias_norm', 'text'], ['lang', 'text'], ['origin', 'text'], ['reviewed', 'boolean']],
      [...aliases.values()], { conflict: ['concept_type', 'alias_norm', 'concept_id'], update: [], batchSize: 2000 });

    await tx.query('UPDATE radar_taxonomy_versions SET stats=$2, failures=$3 WHERE id=$1', [version, JSON.stringify(counts), JSON.stringify(warnings)]);
    return { counts, warnings };
  });
}

export async function runCatalogueSync(db: Connection, directory?: string) {
  if (await activeRun(db, 'sync', 'radar')) throw new Error('A catalogue sync is already running.');
  const runId = await startRun(db, 'sync', 'radar', 'config/*.csv');
  try {
    const report = await loadCatalogues(db, await readCatalogues(directory));
    await finishRun(db, runId, 'ok', report.counts, report.warnings);
    return { runId, report };
  } catch (error) {
    await finishRun(db, runId, 'failed', {}, [error instanceof Error ? error.message : String(error)]);
    throw error;
  }
}
