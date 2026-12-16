// The intake gate (data pipeline step 5): the keys and the ladder as pure functions, the title rules, and a load over a
// database that already holds another source's jobs. Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { companyKey, matchKnown, REPOST_DAYS, sameCompany, shingles, textSimilarity, urlKey, type GateJob, type KnownJob } from '../lib/pipeline/intake';
import { ingestX28, previewX28 } from '../lib/pipeline/load';
import { attentionList } from '../lib/pipeline/quality';
import { sourcesOverview } from '../lib/pipeline/sources';
import { classifyTitle, readTitleRules, titleRules } from '../lib/pipeline/rules/it-titles';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

/** About sixty distinct words: long enough to compare, and never similar to another call with a different seed. */
const longText = (seed: string) => Array.from({ length: 60 }, (_, index) => `${seed}${index}`).join(' ');

test('addresses: query and fragment go, the host is lower case without www, a bare host or a query-only page says nothing', () => {
  assert.equal(urlKey('https://WWW.Example.test/jobs/12345/?utm=1#top'), 'example.test/jobs/12345');
  assert.equal(urlKey('https://example.test/jobs/12345'), 'example.test/jobs/12345');
  assert.equal(urlKey('https://example.test/'), null, 'a bare host');
  assert.equal(urlKey('https://example.test/jobs?id=5'), null, 'the query picks the posting');
  assert.equal(urlKey('https://example.test/jobs/55?lang=de'), 'example.test/jobs/55', 'a number in the path names the posting');
  assert.equal(urlKey('mailto:a@b.test'), null);
  assert.equal(urlKey('not a url'), null);
  assert.equal(urlKey(null), null);
});

test('companies: the CHE number when there is one, otherwise the name without case, accents and legal forms', () => {
  assert.equal(companyKey({ name: 'Beispiel AG', uid: 'CHE-123.456.789' }), 'uid:123456789');
  assert.equal(companyKey({ name: 'Beispiel AG', uid: null }), 'name:beispiel');
  assert.equal(companyKey({ name: 'Société Générale SA', uid: null }), 'name:societe generale');
  assert.equal(companyKey({ name: 'AG', uid: null }), null, 'only a legal form is no name');
  assert.ok(sameCompany({ name: 'Beispiel AG', uid: null }, { name: 'BEISPIEL GmbH', uid: null }));
  assert.ok(sameCompany({ name: 'Anderer Name AG', uid: 'CHE111222333' }, { name: 'Anderer Name AG', uid: null }), 'one side without a number: the names decide');
  assert.ok(!sameCompany({ name: 'Eins AG', uid: 'CHE111222333' }, { name: 'Eins AG', uid: 'CHE999888777' }), 'two different numbers are two companies');
  assert.ok(!sameCompany({ name: 'Eins AG', uid: null }, { name: 'Zwei AG', uid: null }));
});

test('texts: shared five-word sequences; a text that is too short is not compared', () => {
  assert.equal(shingles('a b c d e f').size, 2);
  const text = longText('wort');
  assert.equal(textSimilarity(text, text), 1);
  assert.equal(textSimilarity(text, longText('anders')), 0);
  const half = text.split(' ').slice(0, 40).join(' ');
  assert.ok((textSimilarity(text, half) ?? 0) > 0.99, 'the shorter text is contained in the longer one');
  assert.equal(textSimilarity('zu kurz', text), null);
});

const job = (overrides: Partial<GateJob> = {}): GateJob => ({
  id: 'x28:1', source: 'x28', externalId: '1', url: null, title: 'Software Engineer (m/w/d)', text: longText('wort'), createdAt: '2026-11-20T09:00:00.000Z',
  company: { name: 'Fiktiv Systems AG', uid: null }, cantons: ['ZH'], ...overrides,
});
const known = (overrides: Partial<KnownJob> = {}): KnownJob => ({
  id: 'techmap:9', source: 'techmap', url: null, title: 'Software Engineer', company_name: 'Fiktiv Systems GmbH', company_uid: null,
  created_at: '2026-11-18T09:00:00.000Z', cantons: ['ZH'], ...overrides,
});
const noText = () => undefined;

test('the ladder: address, then company and title within 14 days, then the texts, then unsure; later than 60 days is a new posting', () => {
  // 1. the same address, whatever the rest says
  assert.deepEqual(matchKnown(job({ url: 'https://example.test/jobs/77?x=1' }), [known({ url: 'https://www.example.test/jobs/77/', company_name: 'Ganz anders' })], noText),
    { kind: 'same', rule: 'url', twin: 'techmap:9' });
  // 2. the same company and title (gender marks and percentages do not count), two days apart, the same canton
  assert.deepEqual(matchKnown(job(), [known()], noText), { kind: 'same', rule: 'title', twin: 'techmap:9' });
  assert.deepEqual(matchKnown(job({ cantons: [] }), [known({ cantons: ['BE'] })], noText), { kind: 'same', rule: 'title', twin: 'techmap:9' }, 'no canton known on one side fits');
  // 3. the same company and title, but the canton differs: the texts decide
  const farPlace = known({ cantons: ['GE'] });
  assert.deepEqual(matchKnown(job(), [farPlace], () => longText('wort')), { kind: 'same', rule: 'text', twin: 'techmap:9' });
  assert.deepEqual(matchKnown(job(), [farPlace], () => longText('anders')), { kind: 'new' });
  assert.deepEqual(matchKnown(job(), [farPlace], noText), { kind: 'new' }, 'without a text there is no proof');
  const weeks = known({ created_at: '2026-10-25T09:00:00.000Z' });
  assert.deepEqual(matchKnown(job(), [weeks], () => longText('wort')), { kind: 'same', rule: 'text', twin: 'techmap:9' }, 'three and a half weeks apart, the same text');
  // posted again more than 60 days later: a new job, even with the same text
  const later = known({ created_at: new Date(Date.parse('2026-11-20T09:00:00.000Z') - (REPOST_DAYS + 1) * 86_400_000).toISOString() });
  assert.deepEqual(matchKnown(job(), [later], () => longText('wort')), { kind: 'new' });
  // 4. the same company, another title: the same text is unsure, a very similar title in the same days is unsure, otherwise new
  const other = known({ title: 'Senior Software Engineer' });
  assert.deepEqual(matchKnown(job(), [other], () => longText('wort')), { kind: 'unsure', reason: 'same company, same text, another title', twin: 'techmap:9' });
  assert.deepEqual(matchKnown(job({ title: 'Software Engineer Java' }), [known({ title: 'Software Engineer Java Backend' })], noText),
    { kind: 'unsure', reason: 'same company, a very similar title', twin: 'techmap:9' });
  assert.deepEqual(matchKnown(job({ title: 'Software Engineer' }), [known({ title: 'Projektleiter Hochbau' })], noText), { kind: 'new' });
  // another company is another job
  assert.deepEqual(matchKnown(job(), [known({ company_name: 'Ganz anders AG' })], () => longText('wort')), { kind: 'new' });
  assert.deepEqual(matchKnown(job(), [], noText), { kind: 'new' });
});

test('title rules: an IT term passes, a non-IT term without an IT term is rejected, both or neither is unsure', async () => {
  const rules = titleRules([
    { kind: 'it', match: 'stem', term: 'software' }, { kind: 'it', match: 'word', term: 'IT' },
    { kind: 'non_it', match: 'stem', term: 'pflege' }, { kind: 'non_it', match: 'word', term: 'Koch' },
  ]);
  assert.deepEqual(classifyTitle('Softwareentwickler (m/w/d) 80-100%', rules), { verdict: 'it', term: 'software' });
  assert.deepEqual(classifyTitle('Pflegefachfrau HF', rules), { verdict: 'not_it', term: 'pflege' });
  assert.deepEqual(classifyTitle('Koch / Köchin', rules), { verdict: 'not_it', term: 'koch' });
  assert.deepEqual(classifyTitle('IT-Pflegesoftware Support', rules), { verdict: 'unsure', term: null }, 'both kinds of term');
  assert.deepEqual(classifyTitle('Sachbearbeiter Einkauf', rules), { verdict: 'unsure', term: null });
  assert.deepEqual(classifyTitle('Kochbuchautor', rules), { verdict: 'unsure', term: null }, 'a whole-word term does not match inside another word');
  assert.throws(() => titleRules([{ kind: 'maybe', match: 'word', term: 'x' }]), /unusable row/);
  const decided = titleRules([{ kind: 'always_it', match: 'stem', term: 'mediamati' }, { kind: 'non_it', match: 'word', term: 'lehrer' }]);
  assert.deepEqual(classifyTitle('Lehrer Mediamatik', decided), { verdict: 'it', term: 'mediamati' }, 'a decided title passes the gate');

  // The shipped file keeps its promises on typical titles, in the four languages.
  const shipped = await readTitleRules();
  const verdict = (title: string) => classifyTitle(title, shipped).verdict;
  for (const title of ['Senior Java Developer', 'DevOps Engineer (m/w/d)', 'Data Scientist', 'Software-Entwickler EFZ', 'Développeur Python', 'Sviluppatore Full Stack', 'IT Support Specialist', 'Wirtschaftsinformatiker'])
    assert.equal(verdict(title), 'it', title);
  for (const title of ['Pflegefachfrau 80%', 'Chauffeur Kat. C', 'Koch / Köchin', 'Infirmier diplômé', 'Cuoco', 'Verkäufer/in Detailhandel', 'Maurer EFZ', 'Dentalassistentin'])
    assert.equal(verdict(title), 'not_it', title);
  for (const title of ['Projektleiter', 'Consultant', 'Fachperson Technik']) assert.equal(verdict(title), 'unsure', title);
});

const posting = (overrides: Record<string, unknown> = {}) => ({
  id: '2000', title: 'Software Engineer (m/w/d)', deleted: false, url: 'https://x28.example.test/2000', created: '2026-11-20T09:00:00.000Z',
  updated: '2026-11-20T09:00:00.000Z', language: 'de',
  company: { id: 601, name: 'Fiktiv Systems AG', uid: 'CHE000000601', recruitmentagency: false },
  plaincontent: longText('wort'), geolocations: [{ country: 'CH', province: 'ZH' }], metadata: [], ...overrides,
});

test('a load over another source: known, not IT, linked, to check and new; short records for what is not stored; re-runs and previews', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-intake-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());

  // The other source already gave us two jobs of one company: a recent one with a text, and one that the x28 file will repeat by address.
  await db.query(`INSERT INTO radar_companies(id, source, source_company_id, name) VALUES ('techmap:c1', 'techmap', 'c1', 'Fiktiv Systems GmbH')`);
  await db.query(`INSERT INTO radar_jobs(id, source, external_id, url, title, created_at, first_seen, last_seen, company_id, role_family_id, is_it, text_clean) VALUES
    ('techmap:t1', 'techmap', 't1', 'https://techmap.example.test/jobs/4711', 'Backend Developer', '2026-11-19T09:00:00Z', '2026-11-25', '2026-11-25', 'techmap:c1', 'rf:other-it', true, $1),
    ('techmap:t2', 'techmap', 't2', null, 'Data Engineer', '2026-11-10T09:00:00Z', '2026-11-25', '2026-11-25', 'techmap:c1', 'rf:other-it', true, $2)`,
    [longText('techmaptext'), longText('datatext')]);
  await db.query("INSERT INTO radar_job_locations(job_id, canton, n_locations, is_primary) VALUES ('techmap:t1', 'ZH', 1, true), ('techmap:t2', 'ZH', 1, true)");

  const records = [
    // linked by address (the query and the www do not count)
    posting({ id: '2001', title: 'Entwickler Backend', url: 'https://www.techmap.example.test/jobs/4711/?ref=x28' }),
    // linked by company and title: the same title as t1 after the gender mark, one day apart, the same canton
    posting({ id: '2002', title: 'Backend Developer (m/w/d)', created: '2026-11-20T09:00:00.000Z', plaincontent: longText('own2002') }),
    // linked by text: the same title as t2, another canton and 25 days later, but the same text
    posting({ id: '2003', title: 'Data Engineer', created: '2026-12-05T09:00:00.000Z', geolocations: [{ country: 'CH', province: 'GE' }], plaincontent: longText('datatext') }),
    // posted again 90 days after t2: a new job
    posting({ id: '2004', title: 'Data Engineer', created: '2027-02-08T09:00:00.000Z', geolocations: [{ country: 'CH', province: 'GE' }], plaincontent: longText('datatext') }),
    // the same company and text as t1, another title: stored, and listed to check
    posting({ id: '2005', title: 'Senior Software Architect', created: '2026-11-21T09:00:00.000Z', plaincontent: longText('techmaptext') }),
    // not IT by its title
    posting({ id: '2006', title: 'Pflegefachfrau 80-100%', plaincontent: longText('pflege') }),
    // another company: new
    posting({ id: '2007', title: 'Frontend Developer', company: { id: 602, name: 'Andere Firma AG', uid: 'CHE000000602', recruitmentagency: false }, plaincontent: longText('front') }),
    { id: 'broken', title: '' },
  ];

  // A preview says what would happen and writes nothing.
  const tables = ['radar_jobs', 'radar_companies', 'radar_raw_records', 'radar_job_links', 'radar_pipeline_runs'];
  const counts = async () => Object.fromEntries(await Promise.all(tables.map(async table => [table, (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n])));
  const empty = await counts();
  const preview = await previewX28(db, records, { input: 'x28.json' });
  assert.deepEqual(await counts(), empty);
  const { not_it_sample, linked_sample, to_check_sample, ...funnel } = preview.report;
  assert.deepEqual(funnel, { as_of: '2026-11-20', arrived: 8, invalid: 1, repeated: 0, known: 0, not_it: 1, linked: 3, to_check: 1, new: 2 });
  assert.deepEqual(not_it_sample.map(item => [item.id, item.reason]), [['x28:2006', 'title: pflege']]);
  assert.deepEqual(linked_sample.map(item => [item.id, item.reason, item.twin]), [['x28:2001', 'url', 'techmap:t1'], ['x28:2002', 'title', 'techmap:t1'], ['x28:2003', 'text', 'techmap:t2']]);
  assert.deepEqual(to_check_sample.map(item => [item.id, item.twin]), [['x28:2005', 'techmap:t1']]);

  const first = await ingestX28(db, records, { input: 'x28.json' });
  assert.deepEqual(first.report.intake, { arrived: 8, invalid: 1, repeated: 0, known: 0, not_it: 1, linked: 3, to_check: 1, new: 2 });
  assert.deepEqual(first.report.jobs, { loaded: 3, new: 3, updated: 0, skipped_older: 0 });
  assert.deepEqual(first.report.raw, { new: 7, unchanged: 0 }, 'the raw layer keeps every valid record, rejected ones too');
  assert.deepEqual((await db.query<{ id: string }>("SELECT id FROM radar_jobs WHERE source = 'x28' ORDER BY id")).rows.map(row => row.id), ['x28:2004', 'x28:2005', 'x28:2007']);
  assert.deepEqual((await db.query<{ source_company_id: string }>("SELECT source_company_id FROM radar_companies WHERE source = 'x28' ORDER BY 1")).rows.map(row => row.source_company_id), ['601', '602'],
    'the company of a rejected or linked record is not stored on its account');

  const links = (await db.query<{ external_id: string; outcome: string; reason: string; job_id: string | null; twin_id: string | null }>(
    "SELECT external_id, outcome, reason, job_id, twin_id FROM radar_job_links WHERE source = 'x28' ORDER BY external_id")).rows;
  assert.deepEqual(links, [
    { external_id: '2001', outcome: 'linked', reason: 'url', job_id: 'techmap:t1', twin_id: null },
    { external_id: '2002', outcome: 'linked', reason: 'title', job_id: 'techmap:t1', twin_id: null },
    { external_id: '2003', outcome: 'linked', reason: 'text', job_id: 'techmap:t2', twin_id: null },
    { external_id: '2005', outcome: 'to_check', reason: 'same company, same text, another title', job_id: 'x28:2005', twin_id: 'techmap:t1' },
    { external_id: '2006', outcome: 'not_it', reason: 'title: pflege', job_id: null, twin_id: null },
  ]);

  // The same file again: every record is known, nothing is added, the short records are seen again.
  const before = await counts();
  const second = await ingestX28(db, records, { input: 'x28.json' });
  assert.deepEqual(second.report.intake, { arrived: 8, invalid: 1, repeated: 0, known: 7, not_it: 0, linked: 0, to_check: 0, new: 0 });
  assert.deepEqual(second.report.jobs, { loaded: 3, new: 0, updated: 3, skipped_older: 0 });
  const after = await counts();
  assert.deepEqual({ ...after, radar_pipeline_runs: 0 }, { ...before, radar_pipeline_runs: 0 });
  assert.equal(after.radar_pipeline_runs, before.radar_pipeline_runs + 1);

  // The sources page reads the same data: one row per source, the loads, the last funnel and what needs a look.
  const overview = await sourcesOverview(db);
  assert.deepEqual(overview.sources.map(row => [row.source, row.jobs, row.counted, row.linked, row.not_it, row.to_check]), [['techmap', 2, 2, 0, 0, 0], ['x28', 3, 3, 3, 1, 1]]);
  const [techmap, x28] = overview.sources;
  assert.deepEqual([techmap.from, techmap.to, x28.from, x28.to], ['2026-11-10', '2026-11-19', '2026-11-20', '2027-02-08']);
  assert.deepEqual([techmap.complete?.canton, techmap.complete?.text, techmap.complete?.workload], [1, 1, 0]);
  assert.equal(techmap.last_load, null, 'a source that was never loaded by a run has no last load');
  assert.equal(x28.last_load?.known, 7);
  assert.deepEqual(overview.totals, { jobs: 5, counted: 5, sources: 2, in_several: 2, to_check: 1, not_it: 1 });
  assert.deepEqual(overview.loads.map(load => [load.source, load.records, load.new_jobs, load.known, load.linked, load.not_it]), [['x28', 8, 0, 7, 0, 0], ['x28', 8, 3, 0, 3, 1]]);
  // A posting left out stays listed with the load that turned it away; the unsure match waits on the Quality tab.
  assert.deepEqual(overview.loads.map(load => load.not_it_titles), [[], [{ title: 'Pflegefachfrau 80-100%', reason: 'title: pflege' }]]);
  assert.equal(overview.loads[0].read_by_ai, 0);
  assert.deepEqual((await attentionList(db, 'matches')).map(row => [row.title, row.note]), [['Senior Software Architect', 'same company, same text, another title']]);
  // A person's decision takes a record off the list.
  await db.query("UPDATE radar_job_links SET resolution = 'different' WHERE external_id = '2005'");
  const resolved = await sourcesOverview(db);
  assert.deepEqual([(await attentionList(db, 'matches')).length, resolved.totals.to_check], [0, 0]);
});
