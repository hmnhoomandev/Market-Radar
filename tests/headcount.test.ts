// The Headcount Labs connector (docs/headcountlabs-plan.md): the reader, the client with its free-plan guard and the
// download that can be stopped and continued, against a fake service. Synthetic postings only (plan D12).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { downloadHeadcount, syncStatus } from '../lib/pipeline/headcount-download';
import { adaptHeadcount, levelFromTitle, workloadFromTitle } from '../lib/sources/headcountlabs/adapter';
import { HEADCOUNT_TITLE_GROUPS, headcountPage, headcountUsage } from '../lib/sources/headcountlabs/client';
import { fakeApi, known, lookup, noWait, record } from './headcount-fixtures';

process.env.RADAR_MARKS_FILE = join(tmpdir(), 'no-such-marks.csv');

const now = () => new Date('2026-12-15T10:00:00Z');

async function fresh(context: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-headcount-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  return database();
}

test('a record becomes the neutral shape; what is missing is marked or listed', () => {
  const adapted = adaptHeadcount({ data: [
    record(1, { title: 'Senior Software Engineer (80-100%)', abroad: ['DE'] }),
    record(2, { posted: null, firstSeen: '2026-12-02T00:00:00Z', text: null, city: 'Lausanne', region: 'Canton de Vaud' }),
    record(3, { currentness: 'not_current', city: 'Nirgendwo', region: 'Not Applicable' }),
    { ...record(4), title: known('') },
    { ...record(5), job_id: undefined },
  ] }, { lookup, now: now() });
  assert.equal(adapted.records, 5);
  assert.deepEqual(adapted.invalid, ['record 4: no title', 'record 5: no job_id']);
  const [one, two, three] = adapted.jobs.map(item => item.job);
  assert.deepEqual([one.level, one.workloadMin, one.workloadMax, one.cantons, one.dateEstimated, one.closedAt, one.url],
    ['senior', 80, 100, ['ZH'], false, null, 'https://jobs.example.test/1']);
  assert.equal(one.createdAt, '2026-11-20T08:00:00.000Z');
  assert.deepEqual([two.createdAt, two.dateEstimated, two.text, two.cantons], ['2026-12-02T00:00:00.000Z', true, '', ['VD']]);
  assert.equal(three.closedAt, '2026-12-10T00:00:00.000Z');
  assert.deepEqual(three.cantons, []);
  assert.ok(adapted.warnings.some(warning => /Nirgendwo/.test(warning)));
});

test('a title gives a level and a workload only when it says them', () => {
  assert.deepEqual(['Junior Developer', 'Informatiker Lehrstelle', 'Head of Data', 'Internal Tools Developer', '(Senior) Consultant', 'Junior/Senior Developer', 'Stage Développeur']
    .map(levelFromTitle), ['junior', 'apprentice', 'lead', null, null, null, 'intern']);
  assert.deepEqual([workloadFromTitle('Developer 60%'), workloadFromTitle('Developer 80 – 100 %'), workloadFromTitle('Java 17 Developer')],
    [{ min: 60, max: 60 }, { min: 80, max: 100 }, { min: null, max: null }]);
});

test('every search word group fits the service', () => {
  for (const group of HEADCOUNT_TITLE_GROUPS) assert.ok(group.length <= 400, group);
});

test('a download stops, continues, stores nothing twice, and then asks only for changes', async context => {
  const db = await fresh(context);
  const groups = HEADCOUNT_TITLE_GROUPS.length;
  const first = fakeApi([{ records: [record(1), record(2)], next: 'c1' }]);
  const started = await downloadHeadcount(db, { key: 'fake-key', maxPages: 1, fetchImpl: first.fetchImpl, sleep: noWait, now });
  assert.deepEqual([started.stopped, started.added, started.requests], ['pages', 2, 1]);
  assert.equal(first.seen[0].authorization, 'Bearer fake-key');
  assert.deepEqual(['country', 'currentness', 'limit', 'updated_since', 'cursor'].map(name => first.seen[0].url.searchParams.get(name)), ['CH', 'current,uncertain', '250', null, null]);
  assert.equal(JSON.stringify(started).includes('fake-key'), false);

  // It goes on with the cursor; job 2 comes again in the next page and is stored once.
  const rest = fakeApi([{ records: [record(2), record(3)] }]);
  const done = await downloadHeadcount(db, { key: 'fake-key', fetchImpl: rest.fetchImpl, sleep: noWait, now });
  assert.equal(rest.seen[0].url.searchParams.get('cursor'), 'c1');
  assert.deepEqual([done.stopped, done.added, done.requests], ['end', 1, groups]);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_source_inbox')).rows[0].n, 3);
  assert.deepEqual(await syncStatus(db), { state: null, watermark: '2026-12-14T23:00:00.000Z' });
  assert.equal((await headcountUsage(db, now())).records, 4, 'every delivered record counts');

  // The next run asks for changes since a day before the last snapshot, closed ones included.
  const changes = fakeApi([{ records: [record(1, { currentness: 'not_current' })] }]);
  await downloadHeadcount(db, { key: 'fake-key', fetchImpl: changes.fetchImpl, sleep: noWait, now });
  assert.equal(changes.seen[0].url.searchParams.get('updated_since'), '2026-12-13T23:00:00.000Z');
  assert.equal(changes.seen[0].url.searchParams.get('currentness'), 'current,uncertain,not_current');
  assert.deepEqual((await db.query<{ open: boolean }>('SELECT open FROM radar_source_inbox ORDER BY external_id')).rows.map(row => row.open), [false, true, true]);
});

test('a cursor that stops working restarts its group; errors keep what came', async context => {
  const db = await fresh(context);
  const api = fakeApi([{ records: [record(1)], next: 'old' }, { status: 400 }, { records: [record(1), record(2)] }, { status: 401, code: 'invalid_api_key' }]);
  const result = await downloadHeadcount(db, { key: 'fake-key', fetchImpl: api.fetchImpl, sleep: noWait, now });
  assert.deepEqual(api.seen.slice(1, 3).map(request => request.url.searchParams.get('cursor')), ['old', null]);
  assert.deepEqual([result.stopped, result.added], ['error', 2]);
  assert.match(result.error!, /refused the key/);
  assert.equal((await syncStatus(db)).state?.group, 1);
});

test('the client waits out a short limit and never goes over the plan', async context => {
  const db = await fresh(context);
  const waits: number[] = [];
  const limited = fakeApi([{ status: 429, code: 'rate_limited', headers: { 'retry-after': '2' } }, { records: [record(1)] }]);
  const page = await headcountPage(db, { key: 'fake-key', titles: 'developer', currentness: 'current', fetchImpl: limited.fetchImpl, sleep: async ms => { waits.push(ms); }, now });
  assert.equal(page.ok, true);
  assert.deepEqual(waits, [2000]);

  // The service says almost everything is used: ours follows, and the next page asks for no more than is left.
  await headcountPage(db, { key: 'fake-key', titles: 'developer', currentness: 'current', now,
    fetchImpl: fakeApi([{ records: [record(1)], headers: { 'x-data-records-used': '99990', 'x-data-records-window': 'month' } }]).fetchImpl });
  const last = fakeApi([{ records: [record(1), record(2), record(3), record(4), record(5), record(6), record(7), record(8), record(9), record(10)] }]);
  await headcountPage(db, { key: 'fake-key', titles: 'developer', currentness: 'current', fetchImpl: last.fetchImpl, now });
  assert.equal(last.seen[0].url.searchParams.get('limit'), '10');
  const over = fakeApi([]);
  const refused = await headcountPage(db, { key: 'fake-key', titles: 'developer', currentness: 'current', fetchImpl: over.fetchImpl, now });
  assert.deepEqual([refused.ok, refused.ok ? null : refused.reason, over.seen.length], [false, 'quota', 0]);
  // A new month starts again.
  const january = () => new Date('2027-01-01T00:00:00Z');
  assert.equal((await headcountUsage(db, january())).recordsLeft, 100_000);
});
