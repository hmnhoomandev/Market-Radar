import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { checkCatalogues, loadCatalogues, readCatalogues, runCatalogueSync, type Catalogues } from '../lib/taxonomy/catalogues';
import { listCell, parseCsv } from '../lib/taxonomy/csv';
import { SkillGraph, inferSkills } from '../lib/taxonomy/implications';
import { lookup, lookupMany } from '../lib/taxonomy/lookup';
import { normalize } from '../lib/taxonomy/normalize';

test('normalize() unifies case, diacritics, separators, gender forms and percentages', () => {
  const cases: [string, string][] = [
    ['Informatiker/in EFZ', 'informatiker efz'],
    ['Informatiker:in', 'informatiker'],
    ['Informatiker*innen', 'informatiker'],
    ['Informatiker(in)', 'informatiker'],
    ['InformatikerIn', 'informatiker'],
    ['Leiter/-in ICT', 'leiter ict'],
    ['Software Engineer (m/w/d) 80-100%', 'software engineer'],
    ['Développeur (H/F) 100 %', 'developpeur'],
    ['Data Analyst (all genders) 80 bis 100%', 'data analyst'],
    ['Zürich', 'zurich'],
    ['Strasse / Straße', 'strasse strasse'],
    ['Node.js', 'node js'],
    ['ASP.NET Core', 'asp net core'],
    ['C#', 'c#'],
    ['C++', 'c++'],
    ['CI/CD', 'ci cd'],
    ['T-SQL', 't sql'],
    ['  Power   BI ', 'power bi'],
    ['LinkedIn', 'linkedin'],
    ['Plug-In', 'plug in'],
  ];
  for (const [input, expected] of cases) assert.equal(normalize(input), expected, input);
});

test('parseCsv() reads quoted fields, comments and blank lines', () => {
  const rows = parseCsv('﻿# a comment\nid,label,note\n\na,"Servers, storage",\r\nb,"say ""hi""","line\nbreak"\n# trailing comment\n');
  assert.deepEqual(rows, [
    { id: 'a', label: 'Servers, storage', note: '' },
    { id: 'b', label: 'say "hi"', note: 'line\nbreak' },
  ]);
  assert.throws(() => parseCsv('a,b\n1,2,3\n'), /row 2 has 3 fields/);
  assert.throws(() => parseCsv('a\n"open'), /Unterminated/);
  assert.deepEqual(listCell(' Postgres | Postgre SQL ||'), ['Postgres', 'Postgre SQL']);
});

test('inference goes upwards through the tree and the implications, keeping the strongest requirement', () => {
  const graph = new SkillGraph([
    { id: 'databases', parent_id: null }, { id: 'sql', parent_id: 'databases' },
    { id: 'postgresql', parent_id: 'sql' }, { id: 'mysql', parent_id: 'sql' },
    { id: 'programming', parent_id: null }, { id: 'python', parent_id: 'programming' },
    { id: 'web', parent_id: null }, { id: 'backend', parent_id: 'web' }, { id: 'django', parent_id: 'backend' },
  ], [{ skill_id: 'django', implies_skill_id: 'python' }]);
  assert.deepEqual([...graph.ancestors('postgresql')].sort(), ['databases', 'sql']);
  assert.deepEqual([...graph.ancestors('django')].sort(), ['backend', 'programming', 'python', 'web']);

  assert.deepEqual(inferSkills(graph, [
    { skill_id: 'postgresql', requirement: 'preferred' },
    { skill_id: 'mysql', requirement: 'required' },
  ]), [
    { skill_id: 'databases', requirement: 'required', inferred_from: ['mysql', 'postgresql'] },
    { skill_id: 'sql', requirement: 'required', inferred_from: ['mysql', 'postgresql'] },
  ]);
  // An explicit mention is not repeated as inferred, and a skill-level mention infers no tool.
  assert.deepEqual(inferSkills(graph, [{ skill_id: 'sql', requirement: 'unknown' }, { skill_id: 'postgresql', requirement: 'required' }]),
    [{ skill_id: 'databases', requirement: 'required', inferred_from: ['postgresql', 'sql'] }]);
  assert.deepEqual(inferSkills(graph, [{ skill_id: 'django', requirement: 'preferred' }]).map(row => row.skill_id),
    ['backend', 'programming', 'python', 'web']);

  assert.equal(graph.findCycle(), null);
  const cyclic = new SkillGraph([{ id: 'a', parent_id: 'b' }, { id: 'b', parent_id: null }], [{ skill_id: 'b', implies_skill_id: 'a' }]);
  assert.deepEqual(cyclic.findCycle(), ['a', 'b', 'a']);
});

test('the shipped catalogues pass their checks', async () => {
  const config = await readCatalogues();
  const { errors, warnings } = checkCatalogues(config);
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, [], 'alias collisions or redundant implications in config/');
  assert.equal(config.cantons.length, 27);
  assert.equal(config.regions.length, 7);
  assert.equal(config.roleFamilies.length, 17);
});

test('catalogue checks catch broken hierarchies, implications and families', async () => {
  const config = await readCatalogues();
  const broken: Catalogues = {
    ...config,
    tech: [...config.tech, { id: 'orphan-tool', level: 'tool', parent: 'cat-databases', label_en: 'Orphan', label_de: '', aliases: 'Postgres', esco_uri: '' }],
    implications: [...config.implications,
      { skill_id: 'python', implies: 'django', note: '' },
      { skill_id: 'sql', implies: 'postgresql', note: '' },
      { skill_id: 'cat-databases', implies: 'nosql', note: '' },
      { skill_id: 'nosql', implies: 'sql', note: '' }],
    roleFamilies: [...config.roleFamilies.filter(row => row.id !== 'qa-test'),
      { ...config.roleFamilies.find(row => row.id === 'qa-test')!, refines: 'software-developer|other-it|astronomy' }],
    roleFamilyMembers: [{ family: 'astronaut', esco_uri: '', isco_code: '', label: 'nobody', note: '' }],
  };
  const { errors, warnings } = checkCatalogues(broken);
  assert.ok(errors.some(error => /orphan-tool: a tool needs a skill/.test(error)));
  assert.ok(errors.some(error => /python → django: tools are never inferred/.test(error)));
  assert.ok(errors.some(error => /form a cycle/.test(error)));
  assert.ok(errors.some(error => /unknown family "astronaut"/.test(error)));
  assert.ok(errors.some(error => /give either esco_uri or isco_code/.test(error)));
  assert.ok(errors.some(error => /qa-test: catch-all families neither refine nor are refined/.test(error)));
  assert.ok(errors.some(error => /qa-test: refines unknown family "astronomy"/.test(error)));
  assert.ok(!errors.some(error => /software-developer/.test(error)));
  assert.ok(warnings.some(warning => /"postgres" names postgresql and orphan-tool/.test(warning)));
});

test('catalogues load into a fresh database, link ESCO skills and resolve aliases', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-taxonomy-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();

  // Two synthetic ESCO skills: one the catalogue covers, one it does not.
  const covered = 'http://data.europa.eu/esco/skill/00000000-0000-4000-8000-000000000001';
  await db.query(`INSERT INTO radar_skills(id,uri,origin,label_en,kind) VALUES
    ('esco:00000000-0000-4000-8000-000000000001',$1,'esco','PostgreSQL','hard'),
    ('esco:00000000-0000-4000-8000-000000000002','http://data.europa.eu/esco/skill/00000000-0000-4000-8000-000000000002','esco','advise customers','hard'),
    ('esco:00000000-0000-4000-8000-000000000003','http://data.europa.eu/esco/skill/00000000-0000-4000-8000-000000000003','esco','work in teams','soft')`, [covered]);
  await db.query(`INSERT INTO radar_aliases(concept_type,concept_id,alias,alias_norm,lang,origin,reviewed) VALUES
    ('skill','esco:00000000-0000-4000-8000-000000000001','PostgreSQL-Datenbank','postgresql datenbank','de','esco',true),
    ('skill','esco:00000000-0000-4000-8000-000000000002','SQL','sql','de','esco',true),
    ('skill','esco:00000000-0000-4000-8000-000000000002','Kundenberatung','kundenberatung','de','esco',true),
    ('skill','esco:00000000-0000-4000-8000-000000000003','Kundenberatung','kundenberatung','de','esco',true)`);

  const config = await readCatalogues();
  config.tech = config.tech.map(row => row.id === 'postgresql' ? { ...row, esco_uri: covered } : row);
  const report = await loadCatalogues(db, config);
  assert.equal(report.counts.cantons, 27);
  assert.equal(report.counts.escoLinks, 1);
  assert.equal(report.counts.escoOtherProfessional, 1);
  assert.ok(report.counts.aliases > 1000);
  const fullStack = await db.query<{ refines: string[] }>("SELECT refines FROM radar_role_family_catalog WHERE id = 'rf:full-stack-developer'");
  assert.deepEqual(fullStack.rows[0].refines, ['rf:software-developer', 'rf:web-frontend-developer']);

  const skills = await db.query<{ id: string; canonical_id: string | null; level: string | null; parent_id: string | null }>(
    "SELECT id,canonical_id,level,parent_id FROM radar_skills WHERE origin='esco' ORDER BY id");
  assert.deepEqual(skills.rows.map(row => ({ ...row })), [
    { id: 'esco:00000000-0000-4000-8000-000000000001', canonical_id: 'tech:postgresql', level: null, parent_id: null },
    { id: 'esco:00000000-0000-4000-8000-000000000002', canonical_id: null, level: 'skill', parent_id: 'tech:cat-other-professional' },
    { id: 'esco:00000000-0000-4000-8000-000000000003', canonical_id: null, level: null, parent_id: null },
  ]);

  const terms = await lookupMany(db, 'skill', ['Postgres', 'PostgreSQL-Datenbank', 'MS SQL', 'Power BI', 'ReactJS', 'unheard-of tool']);
  assert.equal(terms.get('Postgres')?.concept_id, 'tech:postgresql');
  assert.equal(terms.get('PostgreSQL-Datenbank')?.concept_id, 'tech:postgresql', 'an ESCO alias resolves to the catalogue entry');
  assert.equal(terms.get('MS SQL')?.concept_id, 'tech:mssql');
  assert.equal(terms.get('Power BI')?.concept_id, 'tech:power-bi');
  assert.equal(terms.get('ReactJS')?.concept_id, 'tech:react');
  assert.equal(terms.get('unheard-of tool')?.status, 'none');
  assert.equal((await lookup(db, 'skill', 'SQL')).concept_id, 'tech:sql', 'our alias beats an ESCO alternative label');
  assert.equal((await lookup(db, 'skill', 'Kundenberatung')).status, 'ambiguous', 'two ESCO concepts and none of ours');
  assert.equal((await lookup(db, 'language', 'Deutsch')).concept_id, 'de');
  assert.equal((await lookup(db, 'language', 'Schweizerdeutsch')).concept_id, 'de');
  assert.equal((await lookup(db, 'education', 'abgeschlossene Berufslehre')).concept_id, 'efz');
  assert.equal((await lookup(db, 'industry', 'Information und Kommunikation')).concept_id, 'J');
  const industry = await db.query<{ concept_id: string }>("SELECT concept_id FROM radar_source_tag_map WHERE tag_type='INDUSTRY' AND tag_id='65000019'");
  assert.equal(industry.rows[0].concept_id, 'J');

  // Loading again through a pipeline run changes nothing and leaves no duplicates.
  const before = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_aliases');
  const again = await runCatalogueSync(db);
  assert.equal(again.report.counts.techSkills, report.counts.techSkills);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_aliases')).rows[0].n,
    before.rows[0].n, 'the second load rebuilds the same aliases');
  assert.ok(again.report.warnings.every(warning => !/no longer in tech-skills/.test(warning)));
});
