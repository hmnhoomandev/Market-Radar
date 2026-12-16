// Portions, repeats, marks and the figures (docs/headcountlabs-plan.md §3). Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { downloadHeadcount } from '../lib/pipeline/headcount-download';
import { inboxSummary, loadPortion, previewPortion, sourceQuality } from '../lib/pipeline/headcount-load';
import { listMarks, markCandidates, seedMarks, setMark } from '../lib/pipeline/marks';
import { qualitySummary } from '../lib/pipeline/quality';
import { findSameOpenings } from '../lib/pipeline/rules/duplicates';
import { SAME_TEXT, textSimilarity } from '../lib/pipeline/intake';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';
import { filterChips, filterOptions } from '../lib/metrics/explorer';
import { emptyFilter, filterQuery, readFilter } from '../lib/metrics/filter';
import { jobDetail, jobList } from '../lib/metrics/jobs';
import { fakeApi, noWait, record, words } from './headcount-fixtures';

// The real first list in vendor-data/ must not reach a test.
process.env.RADAR_MARKS_FILE = join(tmpdir(), 'no-such-marks.csv');

test('the same opening is one employer, one place and one text', () => {
  const job = (id: string, title: string, cantons: string[], text: string | null, created_at = '2026-12-01T10:00:00Z') =>
    ({ id, title, company_id: 'c', created_at, cantons, text });
  const found = findSameOpenings([
    job('1', 'Developer', ['ZH'], words('a')),
    job('2', 'Developer (m/w/d)', ['ZH'], words('a'), '2026-12-05T10:00:00Z'),
    job('3', 'Developer', ['BE'], words('a')),
    job('4', 'Engineer', [], words('a')),
    job('5', 'Developer', ['ZH'], words('b')),
  ], textSimilarity, SAME_TEXT);
  assert.deepEqual([...found].sort(), [['2', '1'], ['4', '1']], 'another canton or another text is another opening');
});

test('a portion at a time, marked employers left out of the figures and brought back', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-headcount-load-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'db');
  const db = await database();
  await loadCatalogues(db, await readCatalogues());

  const reseller = [6, 7, 8].map(n => record(n, { employer: 'Example Remote Jobs', arrangement: 'remote', abroad: ['DE', 'FR'] }));
  const records = [record(1), record(2, { title: 'Junior Software Engineer 2' }), record(3), record(4, { posted: null }), record(5, { employer: 'Fiktiv 1 AG', title: 'Software Engineer 1', text: words('stelle1x') }), ...reseller];
  await downloadHeadcount(db, { key: 'fake-key', fetchImpl: fakeApi([{ records }]).fetchImpl, sleep: noWait, pauseMs: 0 });
  assert.deepEqual((await markCandidates(db)).map(row => [row.name, row.postings]), [['Example Remote Jobs', 3]]);

  await setMark(db, 'Example Remote Jobs', 'reseller', true);
  assert.deepEqual(await inboxSummary(db), { downloaded: 8, waiting: 5, changed: 0, marked: 3, unusable: 0, closed: 0, loaded: 0 });

  const preview = await previewPortion(db, 2);
  assert.deepEqual([preview.size, preview.report.new], [2, 2]);
  assert.ok(preview.estimatedUsd > 0);
  assert.equal((await inboxSummary(db)).loaded, 0, 'a preview stores nothing');

  assert.equal(await loadPortion(db, 2), 2);
  assert.equal(await loadPortion(db, 300), 3, 'the next portion goes on');
  await assert.rejects(loadPortion(db, 300), /No downloaded posting waits/);
  let quality = await sourceQuality(db, 'headcountlabs');
  assert.deepEqual([quality.jobs, quality.published, quality.repeated, quality.text], [5, 4, 1, 5]);
  // Not IT until the AI has read them.
  assert.equal(quality.counted, 0);
  await db.query("UPDATE radar_jobs SET is_it = true WHERE source = 'headcountlabs'");
  assert.equal((await qualitySummary(db)).used, 4);

  // The level and source filters; a posting without a publication date says so.
  const junior = await readFilter(db, { level: 'junior', source: ['headcountlabs', 'nowhere'] });
  assert.deepEqual([junior.level, junior.source, junior.dropped], [['junior'], ['headcountlabs'], ['source=nowhere']]);
  assert.deepEqual((await jobList(db, junior)).rows.map(row => [row.title, row.level]), [['Junior Software Engineer 2', 'junior']]);
  assert.equal((await jobList(db, await readFilter(db, { level: 'unknown' }))).total, 3);
  assert.deepEqual((await filterChips(db, junior)).map(chip => [chip.group, chip.label]), [['Level', 'Junior'], ['Source', 'Headcount Labs']]);
  assert.deepEqual(filterQuery(junior), { level: ['junior'], source: ['headcountlabs'] });
  const options = await filterOptions(db);
  assert.deepEqual(options.level.map(option => [option.label, option.count]), [['Junior', 1], ['Not stated', 3]]);
  assert.deepEqual(options.source, [], 'one source is no choice');
  const listed = (await jobList(db, emptyFilter())).rows;
  assert.equal(listed.filter(row => row.firstSeenDate).length, 1);
  const undated = await jobDetail(db, listed.find(row => row.firstSeenDate)!.id);
  assert.equal(undated!.firstSeenDate, true);

  // A mark on a loaded employer takes its jobs out; turning it off brings them back.
  await setMark(db, 'Fiktiv 2 AG', 'suspicious', true);
  assert.equal((await qualitySummary(db)).used, 3);
  assert.equal((await qualitySummary(db)).left_out.marked, 1);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_universe')).rows[0].n, 3);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_jobs')).rows[0].n, 5, 'nothing is deleted');
  assert.deepEqual((await listMarks(db)).map(mark => [mark.name, mark.jobs, mark.waiting]), [['Example Remote Jobs', 0, 3], ['Fiktiv 2 AG', 1, 1]]);
  await setMark(db, 'Fiktiv 2 AG', 'suspicious', false);
  assert.equal((await qualitySummary(db)).used, 4);

  // The first list from a file does not turn a mark on again.
  const file = join(directory, 'marks.csv');
  await writeFile(file, 'name,reason\nFiktiv 2 AG,suspicious\nThird-Party Posts,placeholder\n');
  assert.equal(await seedMarks(db, file), 1);
  assert.deepEqual((await listMarks(db)).map(mark => mark.name), ['Example Remote Jobs', 'Third-Party Posts']);

  // A posting that changed and closed comes along with the next portion, free.
  await downloadHeadcount(db, { key: 'fake-key', fetchImpl: fakeApi([{ records: [record(1, { currentness: 'not_current', updated: '2026-12-14T00:00:00Z' })] }]).fetchImpl, sleep: noWait, pauseMs: 0 });
  assert.equal((await inboxSummary(db)).changed, 1);
  assert.equal(await loadPortion(db, 0), 0);
  quality = await sourceQuality(db, 'headcountlabs');
  assert.deepEqual([quality.jobs, quality.closed], [5, 1]);
  assert.equal((await inboxSummary(db)).changed, 0);
});
