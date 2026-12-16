import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { closeDatabase, database, migrationFiles } from '../lib/data/db';
import * as vocabulary from '../lib/domain/vocabulary';

const newTables = [
  'radar_taxonomy_versions', 'radar_isco_groups', 'radar_occupations', 'radar_skills', 'radar_skill_implications',
  'radar_occupation_skills', 'radar_role_family_catalog', 'radar_role_family_members', 'radar_aliases',
  'radar_source_tag_map', 'radar_unknown_terms', 'radar_languages', 'radar_cefr_levels', 'radar_education_levels',
  'radar_regions', 'radar_cantons', 'radar_industries', 'radar_agencies', 'radar_agency_phrases',
  'radar_pipeline_runs', 'radar_raw_records', 'radar_companies', 'radar_jobs', 'radar_job_locations',
  'radar_job_tags', 'radar_job_skills', 'radar_job_languages', 'radar_job_fields', 'radar_enrichments', 'radar_issues', 'radar_spot_checks',
];
const newViews = ['radar_job_languages_resolved', 'radar_occupation_families', 'radar_universe'];
const humanTables = ['radar_staff'];

async function useDirectory(directory: string) {
  await closeDatabase();
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  return database();
}

async function relations() {
  const db = await database();
  const { rows } = await db.query<{ name: string; type: string }>(
    `SELECT table_name AS name, table_type AS type FROM information_schema.tables
     WHERE table_schema='public' AND table_name LIKE 'radar\\_%' ORDER BY table_name`);
  return rows;
}

test('migration files are applied in number order and numbers must be unique', async context => {
  assert.deepEqual((await migrationFiles()).map(file => basename(file)), ['001.sql', '002_reference.sql', '003_pipeline.sql', '004_reports.sql', '005_context.sql', '006_levels.sql', '007_neutral_names.sql', '008_links.sql', '009_source_profiles.sql', '010_uploads.sql', '011_api_usage.sql', '012_upload_format.sql', '013_api_limits.sql', '014_tasks.sql', '015_beginners_only.sql', '016_check_mode.sql', '017_headcountlabs.sql', '018_employer_names.sql', '019_titles.sql', '020_monitor_settings.sql']);
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-migrations-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of ['010_b.sql', '002_a.sql', 'notes.sql', '2_short.sql', '003_Upper.sql']) await writeFile(join(directory, name), '');
  assert.deepEqual((await migrationFiles(directory)).map(file => basename(file)), ['002_a.sql', '010_b.sql']);
  await writeFile(join(directory, '002_again.sql'), '');
  await assert.rejects(migrationFiles(directory), /share the number 002/);
});

test('the database builds from scratch twice, and migrations re-apply over existing data', async context => {
  const root = await mkdtemp(join(tmpdir(), 'market-radar-schema-'));
  context.after(async () => {
    await closeDatabase();
    await rm(root, { recursive: true, force: true });
  });

  await useDirectory(join(root, 'first'));
  const first = await relations();
  const names = first.map(row => row.name);
  for (const table of [...newTables, ...humanTables]) assert.ok(names.includes(table), `missing table ${table}`);
  for (const view of newViews) assert.equal(first.find(row => row.name === view)?.type, 'VIEW', `missing view ${view}`);
  await (await database()).query("INSERT INTO radar_languages(code,label_en) VALUES('de','German')");

  // Re-open the same database: every migration runs again and must keep the data.
  await useDirectory(join(root, 'first'));
  assert.deepEqual(await relations(), first);
  assert.equal((await (await database()).query<{ n: number }>('SELECT count(*)::int AS n FROM radar_languages')).rows[0].n, 1);

  // A second database from scratch ends up with the same tables and views.
  await useDirectory(join(root, 'second'));
  assert.deepEqual(await relations(), first);
});

test('schema contract on a fresh database', async context => {
  const root = await mkdtemp(join(tmpdir(), 'market-radar-contract-'));
  context.after(async () => {
    await closeDatabase();
    await rm(root, { recursive: true, force: true });
  });
  const db = await useDirectory(join(root, 'db'));
  // PGlite runs one statement per query call.
  const statements = async (sql: string) => {
    for (const statement of sql.split(/;\s*\n/).map(part => part.trim().replace(/;$/, '')).filter(Boolean)) {
      await db.query(statement);
    }
  };

  await context.test('value lists in lib/domain match the CHECK constraints', async () => {
    const checks: [string, string, readonly string[]][] = [
      ['radar_taxonomy_versions', 'source', vocabulary.taxonomySources],
      ['radar_skills', 'origin', vocabulary.conceptOrigins],
      ['radar_skills', 'kind', vocabulary.skillKinds],
      ['radar_skills', 'level', vocabulary.skillLevels],
      ['radar_occupation_skills', 'relation', vocabulary.occupationRelations],
      ['radar_aliases', 'concept_type', vocabulary.conceptTypes],
      ['radar_aliases', 'origin', vocabulary.aliasOrigins],
      ['radar_source_tag_map', 'concept_type', vocabulary.conceptTypes],
      ['radar_source_tag_map', 'method', vocabulary.mappingMethods],
      ['radar_unknown_terms', 'concept_type', vocabulary.conceptTypes],
      ['radar_unknown_terms', 'status', vocabulary.unknownTermStatuses],
      ['radar_cefr_levels', 'code', vocabulary.cefrLevels],
      ['radar_education_levels', 'bucket', vocabulary.educationBuckets],
      ['radar_cantons', 'country', vocabulary.countries],
      ['radar_pipeline_runs', 'kind', vocabulary.runKinds],
      ['radar_pipeline_runs', 'status', vocabulary.runStatuses],
      ['radar_companies', 'agency_reason', vocabulary.companyAgencyReasons],
      ['radar_companies', 'size_class', vocabulary.sizeClasses],
      ['radar_companies', 'market', vocabulary.markets],
      ['radar_jobs', 'sample', vocabulary.samples],
      ['radar_jobs', 'remote', vocabulary.remoteModes],
      ['radar_jobs', 'agency_reason', vocabulary.jobAgencyReasons],
      ['radar_jobs', 'quality_flags', vocabulary.qualityFlags],
      ['radar_jobs', 'seniority', vocabulary.seniorities],
      ['radar_jobs', 'seniority_group', vocabulary.seniorityGroups],
      ['radar_job_tags', 'tag_type', vocabulary.x28TagTypes],
      ['radar_job_skills', 'origin', vocabulary.skillOrigins],
      ['radar_job_skills', 'requirement', vocabulary.requirements],
      ['radar_job_languages', 'origin', vocabulary.languageOrigins],
      ['radar_job_languages', 'requirement', vocabulary.requirements],
      ['radar_job_fields', 'field', vocabulary.resolvedFields],
      ['radar_job_fields', 'resolved_origin', vocabulary.resolvedOrigins],
      ['radar_job_fields', 'status', vocabulary.fieldStatuses],
      ['radar_issues', 'kind', vocabulary.issueKinds],
      ['radar_issues', 'status', vocabulary.issueStatuses],
      ['radar_spot_checks', 'subject', vocabulary.spotCheckSubjects],
      ['radar_spot_checks', 'verdict', vocabulary.spotCheckVerdicts],
    ];
    for (const [table, column, expected] of checks) {
      const { rows } = await db.query<{ definition: string }>(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND conrelid=$1::regclass`, [table]);
      const list = new RegExp(`\\b${column}\\b\\s*(?:= ANY \\(ARRAY|<@ ARRAY)\\[([^\\]]*)\\]`);
      const found = rows.map(row => list.exec(row.definition)?.[1]).filter(value => value !== undefined);
      assert.equal(found.length, 1, `${table}.${column}: expected one value-list CHECK, found ${found.length}`);
      const values = [...found[0].matchAll(/'([^']*)'/g)].map(match => match[1]);
      assert.deepEqual([...values].sort(), [...expected].sort(), `${table}.${column}`);
    }
  });

  await context.test('a minimal fixture loads, and the views apply the documented rules', async () => {
    await statements(`
      INSERT INTO radar_languages(code,label_en) VALUES ('de','German'),('en','English'),('fr','French');
      INSERT INTO radar_cefr_levels(code,rank) VALUES ('A2',2),('B2',4),('C1',5);
      INSERT INTO radar_role_family_catalog(id,label_en,sort,is_it,catch_all) VALUES
        ('rf:software-developer','Software Developer',1,true,false),('rf:non-it','Non-IT',99,false,true);
      INSERT INTO radar_companies(id,source,source_company_id,name) VALUES ('x28:1','x28','1','Fictional AG');
      INSERT INTO radar_jobs(id,source,external_id,title,created_at,first_seen,last_seen,company_id,role_family_id,is_it,text_clean)
      VALUES
        ('x28:10','x28','10','Junior Developer','2026-11-02T10:00:00+01:00','2026-12-01','2026-12-01','x28:1','rf:software-developer',true,'private text'),
        ('x28:11','x28','11','Junior Developer','2026-11-02T10:00:00+01:00','2026-12-01','2026-12-01','x28:1','rf:software-developer',true,'private text'),
        ('x28:12','x28','12','Mechatroniker','2026-11-03T10:00:00+01:00','2026-12-01','2026-12-01','x28:1','rf:non-it',false,null),
        ('x28:13','x28','13','Old Developer','2026-11-04T10:00:00+01:00','2026-12-01','2026-12-01','x28:1','rf:software-developer',true,null);
      UPDATE radar_jobs SET duplicate_of='x28:10' WHERE id='x28:11';
      UPDATE radar_jobs SET deleted=true WHERE id='x28:13';
    `);

    const universe = await db.query<Record<string, unknown>>('SELECT * FROM radar_universe');
    assert.deepEqual(universe.rows.map(row => row.id), ['x28:10']);
    assert.ok(!('text_clean' in universe.rows[0]), 'the universe view must not expose the private text');
    assert.equal(universe.rows[0].first_seen, '2026-12-01', 'date columns arrive as YYYY-MM-DD text');

    await statements(`
      INSERT INTO radar_job_languages(job_id,language,origin,min_level,requirement,evidence) VALUES
        ('x28:10','de','source','B2','unknown','Deutsch'),
        ('x28:10','de','ai',null,'required','sehr gute Deutschkenntnisse'),
        ('x28:10','en','source','B2','unknown','Englisch'),
        ('x28:10','en','ai','C1','preferred','English is a plus'),
        ('x28:10','fr','manual','A2','preferred',null),
        ('x28:10','fr','ai','C1','required','français');
    `);
    const languages = await db.query<{ language: string; min_level: string; requirement: string; resolved_origin: string; origins: string[] }>(
      'SELECT language,min_level,requirement,resolved_origin,origins FROM radar_job_languages_resolved ORDER BY language');
    assert.deepEqual(languages.rows.map(row => ({ ...row })), [
      // The AI gives no level, so the x28 level fills the gap; the AI's requirement wins.
      { language: 'de', min_level: 'B2', requirement: 'required', resolved_origin: 'ai', origins: ['ai', 'source'] },
      { language: 'en', min_level: 'C1', requirement: 'preferred', resolved_origin: 'ai', origins: ['ai', 'source'] },
      // A manual value beats the AI.
      { language: 'fr', min_level: 'A2', requirement: 'preferred', resolved_origin: 'manual', origins: ['manual', 'ai'] },
    ]);

    await statements(`
      INSERT INTO radar_isco_groups(code,level,parent_code,label_en) VALUES
        ('2',1,null,'Professionals'),('25',2,'2','ICT professionals'),('251',3,'25','Software developers and analysts'),
        ('2512',4,'251','Software developers'),('2514',4,'251','Applications programmers');
      INSERT INTO radar_role_family_catalog(id,label_en,sort,is_it,catch_all) VALUES
        ('rf:mobile-developer','Mobile Developer',4,true,false),('rf:other-it','Other IT',98,true,true);
      INSERT INTO radar_occupations(id,uri,isco_code,label_en) VALUES
        ('esco:o1','http://data.europa.eu/esco/occupation/o1','2512','software developer'),
        ('esco:o2','http://data.europa.eu/esco/occupation/o2','2514','mobile application developer'),
        ('esco:o3','http://data.europa.eu/esco/occupation/o3','2514','ICT application configurator'),
        ('esco:o4','http://data.europa.eu/esco/occupation/o4',null,'mechatronics technician');
      INSERT INTO radar_role_family_members(family_id,occupation_id,isco_code) VALUES
        ('rf:other-it',null,'25'),('rf:software-developer',null,'2512'),('rf:mobile-developer','esco:o2',null);
    `);
    const families = await db.query<{ occupation_id: string; family_id: string; via: string }>(
      'SELECT occupation_id,family_id,via FROM radar_occupation_families ORDER BY occupation_id');
    assert.deepEqual(families.rows.map(row => ({ ...row })), [
      { occupation_id: 'esco:o1', family_id: 'rf:software-developer', via: 'isco:2512' }, // the longest prefix wins
      { occupation_id: 'esco:o2', family_id: 'rf:mobile-developer', via: 'occupation' }, // an occupation member beats its ISCO group
      { occupation_id: 'esco:o3', family_id: 'rf:other-it', via: 'isco:25' },
      { occupation_id: 'esco:o4', family_id: 'rf:non-it', via: 'default' },
    ]);
  });

  await context.test('constraints reject values outside the model', async () => {
    await assert.rejects(db.query("UPDATE radar_jobs SET quality_flags='{bogus}' WHERE id='x28:10'"), /check constraint/);
    await assert.rejects(db.query("UPDATE radar_jobs SET via_agency=true WHERE id='x28:10'"), /check constraint/,
      'an agency job needs a reason');
    await assert.rejects(db.query("UPDATE radar_jobs SET workload_min=100, workload_max=80 WHERE id='x28:10'"), /check constraint/);
    await assert.rejects(db.query(
      "INSERT INTO radar_skills(id,origin,label_en,kind) VALUES ('esco:no-uri','esco','Missing URI','hard')"), /check constraint/);
    await assert.rejects(db.query(
      "INSERT INTO radar_job_skills(job_id,skill_id,origin) VALUES ('x28:10','tech:sql','inferred')"), /violates/);
  });

  await context.test('open issues and the AI cache stay unique across re-runs', async () => {
    const issue = "INSERT INTO radar_issues(job_id,kind,field) VALUES ('x28:10','conflict','role_family')";
    await db.query(issue);
    await assert.rejects(db.query(issue), /duplicate key/);
    await db.query("UPDATE radar_issues SET status='resolved', resolved_at=now() WHERE job_id='x28:10'");
    await db.query(issue);

    const enrichment = (valid: boolean) => db.query(
      'INSERT INTO radar_enrichments(job_id,model,prompt_version,text_hash,valid) VALUES ($1,$2,$3,$4,$5)',
      ['x28:10', 'model-a', 'v1', 'hash-1', valid]);
    await enrichment(false);
    await enrichment(true);
    await enrichment(false);
    await assert.rejects(enrichment(true), /duplicate key/);
  });
});
