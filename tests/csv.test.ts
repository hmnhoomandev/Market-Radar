// The CSV connector and the generic loader (data pipeline step 8): reading a provider's columns, the neutral shape, and a
// load into a database that has no profile for the source yet. Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { adaptPlan, planCsv, readProfile } from '../lib/pipeline/csv-ingest';
import { ingestJobs, previewJobs } from '../lib/pipeline/load-generic';
import { applyResolution, readFamilies } from '../lib/pipeline/resolve';
import { readEntryTerms } from '../lib/pipeline/rules/entry-level';
import { levelFromWord } from '../lib/sources/canonical';
import { cantonsOf, guessMapping, parseDate, parseWorkload, placeLookup, readCsvTable, sniffDelimiter } from '../lib/sources/csv/adapter';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

const lookup = placeLookup(
  [{ code: 'ZH', labels: ['Zürich', 'Zurich'] }, { code: 'GE', labels: ['Genève', 'Genf', 'Geneva'] }, { code: 'LU', labels: ['Luzern'] }, { code: 'ZG', labels: ['Zug'] }],
  [{ place: 'Winterthur', canton: 'ZH' }]);

test('delimiters are sniffed, columns are matched by their names in four languages, a column is used once', () => {
  assert.equal(sniffDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(sniffDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(sniffDelimiter('a\tb\tc'), '\t');
  assert.equal(sniffDelimiter('"a;b",c,d\n1,2,3'), ',', 'a delimiter inside quotes does not count');
  assert.deepEqual(guessMapping(['Stellentitel', 'Firma', 'Ort', 'Publiziert', 'Beschreibung', 'Link', 'Pensum', 'Sprache']),
    { title: 'Stellentitel', company: 'Firma', created: 'Publiziert', text: 'Beschreibung', url: 'Link', place: 'Ort', workload: 'Pensum', language: 'Sprache' });
  assert.deepEqual(guessMapping(['Job Title', 'Company Name', 'Location', 'Date', 'Description', 'URL']),
    { title: 'Job Title', company: 'Company Name', created: 'Date', text: 'Description', url: 'URL', place: 'Location' });
  assert.deepEqual(guessMapping(['Foo', 'Bar']), {});
});

test('dates, workloads, places and level words', () => {
  assert.equal(parseDate('24.12.2026'), '2026-12-24T12:00:00.000Z');
  assert.equal(parseDate('24/12/2026'), '2026-12-24T12:00:00.000Z');
  assert.equal(parseDate('2026-12-24'), '2026-12-24T12:00:00.000Z');
  assert.equal(parseDate('2026-12-24T10:30:00+01:00'), '2026-12-24T09:30:00.000Z');
  assert.equal(parseDate('24.12.2026 08:15'), '2026-12-24T08:15:00.000Z');
  assert.equal(parseDate('gestern'), null);
  assert.equal(parseDate('31.02.2026'), null);
  assert.equal(parseDate(''), null);
  assert.deepEqual(parseWorkload('80-100%'), { min: 80, max: 100 });
  assert.deepEqual(parseWorkload('100 %'), { min: 100, max: 100 });
  assert.deepEqual(parseWorkload('60 bis 80'), { min: 60, max: 80 });
  assert.deepEqual(parseWorkload('Vollzeit'), { min: 100, max: 100 });
  assert.deepEqual(parseWorkload('nach Vereinbarung'), { min: null, max: null });
  assert.deepEqual(cantonsOf('Zürich', lookup), { cantons: ['ZH'], unknown: [] });
  assert.deepEqual(cantonsOf('8001 Zürich', lookup), { cantons: ['ZH'], unknown: [] }, 'a postal code is ignored');
  assert.deepEqual(cantonsOf('Luzern / Zug, Winterthur', lookup), { cantons: ['LU', 'ZG', 'ZH'], unknown: [] });
  assert.deepEqual(cantonsOf('Genf', lookup), { cantons: ['GE'], unknown: [] });
  assert.deepEqual(cantonsOf('Nirgendwo', lookup), { cantons: [], unknown: ['Nirgendwo'] });
  assert.deepEqual(cantonsOf(undefined, lookup), { cantons: [], unknown: [] });
  assert.deepEqual(['Praktikum', 'Lehrstelle', 'Trainee', 'Projektassistent', 'Junior', 'Mid-Level', 'Senior', 'Head of IT', 'Mitarbeiter'].map(levelFromWord),
    ['intern', 'apprentice', 'trainee', null, 'junior', 'mid', 'senior', 'lead', null]);
  assert.equal(levelFromWord('Assistant'), 'assistant');
});

const text = (seed: string) => Array.from({ length: 60 }, (_, index) => `${seed}${index}`).join(' ');
const firstFile = [
  'Stellentitel;Firma;Ort;Publiziert;Beschreibung;Link;Pensum;Stufe',
  `Software Engineer (m/w/d);Fiktiv Systems AG;Zürich;20.11.2026;${text('eins')} kontakt hr@beispiel.test;https://csv.example.test/jobs/501;80-100%;Senior`,
  `Pflegefachfrau;Spital AG;Bern;21.11.2026;${text('zwei')};;100%;`,
  `Sachbearbeiter Einkauf;Handel AG;Luzern / Zug;22.11.2026;"${text('drei')}, mit Komma";https://csv.example.test/jobs/503;;`,
  `Junior Entwickler;Fiktiv Systems AG;Nirgendwo;2026-11-23;${text('vier')};https://csv.example.test/jobs/504;60%;Praktikum`,
  ';Leer AG;Bern;24.11.2026;nichts;;;',
].join('\r\n');

test('a CSV file is read into the neutral shape; rows that cannot be used are listed', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-csv-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());

  const plan = await planCsv(db, firstFile, { source: 'jobsch' });
  assert.deepEqual([plan.from, plan.missing, plan.table.delimiter, plan.table.rows.length], ['guessed', [], ';', 5]);
  assert.equal(plan.mapping.level, 'Stufe');
  await assert.rejects(planCsv(db, 'a,b\n1,2', { source: 'jobsch' }).then(result => adaptPlan(db, result, 'jobsch')), /Match a column to: Title, Company, Created date/);
  await assert.rejects(adaptPlan(db, plan, 'No Good!'), /A source name is 2 to 32/);

  const adapted = await adaptPlan(db, plan, 'jobsch');
  assert.equal(adapted.records, 5);
  assert.deepEqual(adapted.invalid, ['row 6: no title']);
  assert.equal(adapted.jobs.length, 4);
  assert.ok(adapted.warnings.some(warning => /Nirgendwo/.test(warning) && /places\.csv/.test(warning)));
  const [engineer, , , intern] = adapted.jobs.map(item => item.job);
  assert.deepEqual([engineer.cantons, engineer.workloadMin, engineer.workloadMax, engineer.level, engineer.company.id], [['ZH'], 80, 100, 'senior', 'jobsch:fiktiv-systems-ag']);
  assert.deepEqual([intern.level, intern.cantons, intern.createdAt], ['intern', [], '2026-11-23T12:00:00.000Z']);
  assert.match(engineer.externalId, /^[0-9a-f]{16}$/, 'no id column: a stable id from the address');
  assert.equal(adapted.jobs[2].job.text.includes(', mit Komma'), true, 'quoted cells keep their commas');

  // The same plan on the same rows gives the same ids.
  const again = await adaptPlan(db, plan, 'jobsch');
  assert.deepEqual(again.jobs.map(item => item.job.id), adapted.jobs.map(item => item.job.id));

  // Preview: the funnel, nothing written.
  const options = { input: 'C:/private/jobsch.csv', asOf: '2026-12-01', profile: { name: 'Jobs.ch export', itOnly: false, delimiter: plan.table.delimiter, mapping: plan.mapping as Record<string, string> } };
  const preview = await previewJobs(db, 'jobsch', adapted, options);
  const { not_it_sample, ...funnel } = preview.report;
  assert.deepEqual(funnel, { as_of: '2026-12-01', arrived: 5, invalid: 1, repeated: 0, known: 0, not_it: 1, linked: 0, to_check: 0, new: 3, linked_sample: [], to_check_sample: [] });
  assert.deepEqual(not_it_sample.map(item => item.reason), ['title: pflege']);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_jobs')).rows[0].n, 0);
  assert.equal(await readProfile(db, 'jobsch'), null);

  // The load.
  const first = await ingestJobs(db, 'jobsch', adapted, options);
  assert.deepEqual(first.report.intake, { arrived: 5, invalid: 1, repeated: 0, known: 0, not_it: 1, linked: 0, to_check: 0, new: 3 });
  assert.deepEqual(first.report.jobs, { loaded: 3, new: 3, updated: 0, skipped_older: 0 });
  assert.deepEqual(first.report.raw, { new: 4, unchanged: 0 }, 'the raw layer keeps the rejected record too');
  assert.deepEqual(first.report.pii, { texts_with_email: 1, texts_with_phone: 0, emails: 1, phones: 0 });
  const profile = await readProfile(db, 'jobsch');
  assert.deepEqual([profile?.name, profile?.it_only, profile?.delimiter, profile?.mapping.title], ['Jobs.ch export', false, ';', 'Stellentitel']);

  const jobs = (await db.query<{ title: string; is_it: boolean; seniority: string | null; seniority_group: string | null; is_entry_level: boolean | null; workload_min: number | null; text_clean: string | null; quality_flags: string[] }>(
    "SELECT title, is_it, seniority, seniority_group, is_entry_level, workload_min, text_clean, quality_flags FROM radar_jobs WHERE source = 'jobsch' ORDER BY title")).rows;
  assert.deepEqual(jobs.map(job => [job.title, job.is_it, job.seniority, job.seniority_group, job.is_entry_level]), [
    ['Junior Entwickler', false, 'intern', 'junior', true],
    ['Sachbearbeiter Einkauf', false, null, null, null],
    ['Software Engineer (m/w/d)', false, 'senior', 'senior', null],
  ], 'a source that is not IT-only: not counted as IT until the AI has read the posting');
  assert.match(jobs[2].text_clean!, /\[EMAIL\]/);
  assert.deepEqual(jobs[0].quality_flags.sort(), ['language_unknown', 'no_location']);
  assert.deepEqual((await db.query("SELECT canton FROM radar_job_locations l JOIN radar_jobs j ON j.id = l.job_id WHERE j.title = 'Sachbearbeiter Einkauf' ORDER BY canton")).rows, [{ canton: 'LU' }, { canton: 'ZG' }]);
  assert.deepEqual((await db.query("SELECT outcome, reason FROM radar_job_links WHERE source = 'jobsch'")).rows, [{ outcome: 'not_it', reason: 'title: pflege' }]);

  // The AI's reading makes a posting IT: the same rule that lets the AI decide for every other source.
  const engineerId = (await db.query<{ id: string }>("SELECT id FROM radar_jobs WHERE title LIKE 'Software Engineer%'")).rows[0].id;
  await db.query("UPDATE radar_job_fields SET ai_value = 'true' WHERE job_id = $1 AND field = 'is_it'", [engineerId]);
  await applyResolution(db, [engineerId], { families: await readFamilies(db), entry: await readEntryTerms() });
  assert.deepEqual((await db.query<{ id: string }>('SELECT id FROM radar_universe')).rows.map(row => row.id), [engineerId]);

  // The next file of the provider: another column order, the saved matching still applies, the same postings are known.
  const nextFile = ['Link;Firma;Stellentitel;Publiziert;Ort;Beschreibung;Pensum;Stufe',
    `https://csv.example.test/jobs/501;Fiktiv Systems AG;Software Engineer (m/w/d);20.11.2026;Zürich;${text('eins')} kontakt hr@beispiel.test;80-100%;Senior`,
    `https://csv.example.test/jobs/505;Neu AG;Cloud Engineer;25.11.2026;Genf;${text('fuenf')};100%;`].join('\n');
  const next = await planCsv(db, nextFile, { source: 'jobsch' });
  assert.deepEqual([next.from, next.missing], ['saved', []]);
  const second = await ingestJobs(db, 'jobsch', await adaptPlan(db, next, 'jobsch'), { input: 'jobsch-2.csv', asOf: '2026-12-08' });
  assert.deepEqual(second.report.intake, { arrived: 2, invalid: 0, repeated: 0, known: 1, not_it: 0, linked: 0, to_check: 0, new: 1 });
  assert.equal((await readProfile(db, 'jobsch'))?.name, 'Jobs.ch export', 'a load without a profile keeps the saved one');
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_jobs WHERE source = 'jobsch'")).rows[0].n, 4);

  // Rows that repeat an id inside one file count once.
  const table = readCsvTable('Id,Title,Company,Date\n7,Software Engineer,Eins AG,01.12.2026\n7,Software Engineer,Eins AG,01.12.2026');
  const repeated = await ingestJobs(db, 'csvtwo', await adaptPlan(db, await planCsv(db, 'Id,Title,Company,Date\n7,Software Engineer,Eins AG,01.12.2026\n7,Software Engineer,Eins AG,01.12.2026', { source: 'csvtwo' }), 'csvtwo'), { input: 'two.csv' });
  assert.equal(table.rows.length, 2);
  assert.equal(repeated.report.repeated_ids, 1);
});
