// The TechMap connector (data pipeline step 9): the reader of schema.org JobPosting objects, and the client with its
// monthly request counter, against a fake API that never leaves the machine. Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { emptyFilter } from '../lib/metrics/filter';
import { postingsMetric } from '../lib/metrics/index';
import { highlightsMetric } from '../lib/metrics/insights';
import { pullTechmap, techmapLoadedThrough, waitingFetches } from '../lib/pipeline/techmap-pull';
import { loadUpload, reviewFile } from '../lib/pipeline/upload-review';
import { readUpload } from '../lib/pipeline/uploads';
import { ingestJobs, previewJobs } from '../lib/pipeline/load-generic';
import { placeLookup } from '../lib/sources/csv/adapter';
import { adaptTechmap, techmapPostings } from '../lib/sources/techmap/adapter';
import { countTechmap, fetchTechmap, recordLimit, requestsLeft, requestsUsed, reserveRequest, usageMonth, type FetchLike } from '../lib/sources/techmap/client';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

const lookup = placeLookup([{ code: 'ZH', labels: ['Zürich', 'Zurich'] }, { code: 'BE', labels: ['Bern'] }, { code: 'GE', labels: ['Genève', 'Geneva'] }], []);
const words = (seed: string) => Array.from({ length: 60 }, (_, index) => `${seed}${index}`).join(' ');

const posting = (n: number, extra: Record<string, unknown> = {}) => ({
  identifier: { '@type': 'PropertyValue', value: `tm-${n}` },
  url: `https://tm.example.test/jobs/${n}`,
  title: `Software Engineer ${n}`,
  description: `<p>${words(`stelle${n}x`)}</p><ul><li>Python</li></ul>`,
  datePosted: '2026-11-20T08:00:00Z',
  validThrough: '2026-12-01',
  hiringOrganization: { '@type': 'Organization', name: 'Fiktiv Systems AG' },
  jobLocation: { '@type': 'Place', address: { addressLocality: 'Winterthur', addressRegion: 'Zürich', addressCountry: 'CH' } },
  ...extra,
});

test('a JobPosting becomes the neutral shape; what cannot be read is listed', () => {
  const body = { data: [
    posting(1, { careerLevel: 'Junior', workHours: '80-100%', inLanguage: 'DE' }),
    posting(2, { jobLocation: [{ address: { addressLocality: 'Bern' } }, { address: { addressRegion: 'Genève' } }], identifier: undefined }),
    posting(3, { hiringOrganization: undefined }),
    posting(4, { datePosted: 'gestern' }),
    posting(5, { jobLocation: { address: { addressLocality: 'Nirgendwo' } }, description: undefined }),
    'kein Objekt',
  ] };
  const adapted = adaptTechmap(body, { source: 'techmap', lookup });
  assert.equal(adapted.records, 6);
  assert.deepEqual(adapted.invalid, ['record 3: no company', 'record 4: no valid datePosted', 'record 6: not an object']);
  const [one, two, five] = adapted.jobs.map(item => item.job);
  assert.deepEqual([one.id, one.level, one.cantons, one.workloadMin, one.workloadMax, one.language, one.closedAt], ['techmap:tm-1', 'junior', ['ZH'], 80, 100, 'de', '2026-12-01T12:00:00.000Z']);
  assert.match(one.text, /^stelle1x0 stelle1x1/);
  assert.match(one.text, /- Python/, 'the HTML is turned into plain text');
  assert.equal(one.company.id, 'techmap:fiktiv-systems-ag');
  assert.match(two.externalId, /^[0-9a-f]{16}$/, 'no identifier: a stable id from the address');
  assert.deepEqual(two.cantons, ['BE', 'GE'], 'one canton for each location');
  assert.deepEqual([five.cantons, five.text], [[], '']);
  assert.ok(adapted.warnings.some(warning => /Nirgendwo/.test(warning)));
  assert.deepEqual(adaptTechmap([posting(7)], { source: 'techmap', lookup }).jobs.map(item => item.job.id), ['techmap:tm-7'], 'a plain array works too');
  assert.throws(() => techmapPostings({ message: 'You are not subscribed to this API.' }), /no list of postings/);
});

test('a posting of the real API: flat fields over the schema.org posting under jsonLD', () => {
  const real = {
    title: 'Software Developer', company: 'Fiktiv Systems AG', dateCreated: '2026-12-01T10:00:00.000Z', city: 'Rotkreuz', state: 'Zug', language: 'de',
    careerLevel: ['Junior'], workType: ['FullTime'], isDuplicate: false,
    jsonLD: { identifier: 'abc123', url: 'https://tm.example.test/jobs/abc123', description: words('echt'), datePosted: '2026-12-01', validThrough: '2099-01-01T00:00:00.000Z', jobLocation: { address: { addressLocality: 'Rotkreuz', addressCountry: 'Switzerland' } } },
  };
  const zug = placeLookup([{ code: 'ZG', labels: ['Zug'] }], []);
  const [job] = adaptTechmap({ result: [real] }, { source: 'techmap', lookup: zug }).jobs.map(item => item.job);
  assert.deepEqual([job.id, job.title, job.company.name, job.level, job.cantons, job.workloadMin, job.workloadMax, job.url, job.closedAt],
    ['techmap:abc123', 'Software Developer', 'Fiktiv Systems AG', 'junior', ['ZG'], 100, 100, 'https://tm.example.test/jobs/abc123', null]);
  assert.match(job.text, /^echt0 echt1/);
});

test('a count is one request and reads the total', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-techmap-count-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  let asked = '';
  const fetchImpl: FetchLike = async url => { asked = url; return { ok: true, status: 200, json: async () => ({ totalCount: '516' }) }; };
  const result = await countTechmap(db, { key: 'fake-key', since: '2026-09-15', until: '2026-12-13', level: 'Junior', fetchImpl, now: new Date('2026-12-05T00:00:00Z') });
  assert.deepEqual(result, { total: 516, used: 1, quota: 100 });
  assert.equal(new URL(asked).pathname, '/api/v2/jobs/count');
  assert.equal(new URL(asked).searchParams.get('careerLevel'), 'Junior');
});

/** A fake API: `pages` answers of the given sizes, in order; the requests it saw are kept. */
function fakeApi(sizes: number[], status = 200) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    seen.push({ url, headers: init.headers });
    const size = sizes[seen.length - 1] ?? 0;
    return { ok: status === 200, status, json: async () => ({ data: Array.from({ length: size }, (_, index) => posting(seen.length * 100 + index)) }) };
  };
  return { fetchImpl, seen };
}

test('the client counts every request, pages until the last page, and stops at the quota', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-techmap-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());
  const now = new Date('2026-12-05T10:00:00Z');
  const month = usageMonth(now);
  assert.equal(month, '2026-12');

  // The last page is a short one.
  const first = fakeApi([10, 10, 4, 10]);
  const result = await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 10, fetchImpl: first.fetchImpl, now });
  assert.deepEqual([result.requests, result.postings.length, result.stopped, result.used, result.quota, result.error], [3, 24, 'end', 3, 100, null]);
  assert.equal(first.seen.length, 3);
  const url = new URL(first.seen[0].url);
  assert.deepEqual([url.host, url.pathname, url.searchParams.get('countryCode'), url.searchParams.get('dateCreatedMin'), url.searchParams.get('dateCreatedMax'), url.searchParams.get('dateCreated'), url.searchParams.get('page')],
    ['daily-international-job-postings.p.rapidapi.com', '/api/v2/jobs/search', 'ch', '2026-11-01', '2026-12-05', null, '1']);
  assert.equal(url.searchParams.get('isDuplicate'), 'false');
  assert.match(url.searchParams.get('title')!, /developer/, 'IT title words by default');
  assert.equal(url.searchParams.get('careerLevel'), null, 'no level unless asked');
  assert.deepEqual(first.seen.map(item => new URL(item.url).searchParams.get('page')), ['1', '2', '3']);
  assert.equal(first.seen[0].headers['X-RapidAPI-Key'], 'fake-key');
  assert.equal(JSON.stringify(result).includes('fake-key'), false, 'the key is not in the result');

  // The page limit of one call.
  const limited = await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 2, title: 'developer', fetchImpl: fakeApi([10, 10, 10]).fetchImpl, now });
  assert.deepEqual([limited.requests, limited.stopped, limited.used], [2, 'pages', 5]);

  // The quota: the request over it is never sent.
  const capped = fakeApi([10, 10, 10, 10]);
  const spent = await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 10, quota: 7, fetchImpl: capped.fetchImpl, now });
  assert.deepEqual([spent.requests, spent.postings.length, spent.stopped, spent.used], [2, 20, 'quota', 7]);
  assert.equal(capped.seen.length, 2);
  const none = fakeApi([10]);
  assert.equal((await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 3, quota: 7, fetchImpl: none.fetchImpl, now })).stopped, 'quota');
  assert.equal(none.seen.length, 0, 'nothing is sent when the quota is spent');

  // Another month starts at zero; a quota of zero allows nothing.
  assert.equal(await requestsUsed(db, 'techmap', '2027-01'), 0);
  assert.equal(await reserveRequest(db, 'techmap', 5, '2027-01'), 1);
  assert.equal(await reserveRequest(db, 'techmap', 0, '2027-01'), null);

  // An error answer keeps the pages before it and the count; a refused key says so without the key.
  const refused = await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 3, fetchImpl: fakeApi([10], 403).fetchImpl, now: new Date('2027-02-01T00:00:00Z') });
  assert.deepEqual([refused.stopped, refused.requests, refused.used, refused.postings.length], ['error', 1, 1, 0]);
  assert.match(refused.error!, /refused the key \(HTTP 403\)/);
  assert.equal(refused.error!.includes('fake-key'), false);
  const broken = await fetchTechmap(db, { pauseMs: 0, key: 'fake-key', since: '2026-11-01', maxPages: 3, fetchImpl: async () => { throw new Error('socket hang up, key fake-key'); }, now: new Date('2027-03-01T00:00:00Z') });
  assert.deepEqual([broken.stopped, broken.error, broken.used], ['error', 'TechMap could not be reached.', 1], 'a request that fails still counts');
  await assert.rejects(fetchTechmap(db, { pauseMs: 0, key: '', since: '2026-11-01', maxPages: 1 }), /No RapidAPI key/);
  await assert.rejects(fetchTechmap(db, { pauseMs: 0, key: 'k', since: '2026-13-01', maxPages: 1 }), /Invalid date/);
  await assert.rejects(fetchTechmap(db, { pauseMs: 0, key: 'k', since: '2026-11-01', maxPages: 0 }), /--pages/);

  // The answers go through the same gate as every other source; the second load finds them all known.
  const adapted = adaptTechmap(result.postings, { source: 'techmap', lookup });
  const options = { input: 'techmap.json', asOf: '2026-12-05', profile: { name: 'TechMap', kind: 'api' as const, itOnly: false } };
  const preview = await previewJobs(db, 'techmap', adapted, options);
  assert.equal(preview.report.new, 24);
  const loaded = await ingestJobs(db, 'techmap', adapted, options);
  assert.deepEqual(loaded.report.jobs, { loaded: 24, new: 24, updated: 0, skipped_older: 0 });
  const again = await ingestJobs(db, 'techmap', adapted, options);
  assert.deepEqual([again.report.intake.known, again.report.intake.new], [24, 0]);
  const profile = (await db.query<{ kind: string; name: string; it_only: boolean }>("SELECT kind, name, it_only FROM radar_source_profiles WHERE source = 'techmap'")).rows[0];
  assert.deepEqual(profile, { kind: 'api', name: 'TechMap', it_only: false });
});

test('what the provider says is left comes before the calendar month', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-techmap-limit-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });
  const december = new Date('2026-12-20T00:00:00Z');
  await recordLimit(db, 'techmap', headers({ 'x-ratelimit-requests-remaining': '2', 'x-ratelimit-requests-reset': String(25 * 24 * 3600) }), december);
  // A new calendar month inside the same paid cycle: still only what the provider said.
  const january = new Date('2027-01-02T00:00:00Z');
  assert.equal(await requestsLeft(db, 'techmap', 100, january), 2);
  assert.equal(await reserveRequest(db, 'techmap', 100, '2027-01', january), 1);
  assert.equal(await reserveRequest(db, 'techmap', 100, '2027-01', january), 2);
  assert.equal(await reserveRequest(db, 'techmap', 100, '2027-01', january), null);
  // After the cycle ends there is a full quota again, whatever the month's counter says.
  const later = new Date('2027-01-20T00:00:00Z');
  assert.equal(await requestsLeft(db, 'techmap', 100, later), 100);
  assert.equal(await reserveRequest(db, 'techmap', 100, '2027-01', later), 3);
  assert.equal(await requestsLeft(db, 'techmap', 100, later), 99);
  // An answer without the headers changes nothing.
  await recordLimit(db, 'techmap', undefined, later);
  assert.equal(await requestsLeft(db, 'techmap', 100, later), 99);
});

test('a fetch for the page keeps what it bought, waits for the editor and loads once', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-techmap-pull-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'db');
  const db = await database();
  await loadCatalogues(db, await readCatalogues());
  const answer = { result: [posting(1, { dateCreated: '2026-11-20T08:00:00.000Z' }), posting(2, { dateCreated: '2026-12-01T08:00:00.000Z' })] };
  const fetchImpl: FetchLike = async () => ({ ok: true, status: 200, json: async () => answer });
  const result = await pullTechmap(db, { key: 'fake-key', since: '2026-11-01', until: '2026-12-13', level: 'beginner', pages: 3, directory: join(directory, 'out'), fetchImpl, pauseMs: 0 });
  assert.deepEqual([result.received, result.requests, result.stopped], [2, 1, 'end']);
  assert.equal((await waitingFetches(db)).length, 1);
  const upload = (await readUpload(db, result.uploadId!))!;
  assert.equal(JSON.parse(await readFile(join(directory, 'out', upload.file_name), 'utf8')).length, 2);
  assert.equal((await reviewFile(db, upload)).preview?.report.new, 2);
  assert.equal(await techmapLoadedThrough(db), null);
  assert.equal(await loadUpload(db, upload, null), 2);
  assert.equal(await techmapLoadedThrough(db), '2026-12-01');
  assert.equal(await loadUpload(db, upload, null), 0);
});

test('a download for beginners only is left out of the beginner share until a wider load sees the job', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-beginners-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  await loadCatalogues(db, await readCatalogues());
  const load = (postings: unknown[], beginnersOnly: boolean) =>
    ingestJobs(db, 'techmap', adaptTechmap(postings, { source: 'techmap', lookup }), { input: 'file.json', beginnersOnly });
  const junior = (n: number) => posting(n, { title: `Junior Software Engineer ${n}`, careerLevel: 'Junior' });
  await load([junior(1), junior(2), junior(3)], true);
  await load([posting(4, { title: 'Senior Software Engineer', careerLevel: 'Senior' })], false);
  const figures = async () => (await highlightsMetric(db, emptyFilter())).data;
  let data = await figures();
  assert.deepEqual([data.jobs.total, data.entry.count, data.entry.base, data.narrow], [4, 0, 1, 3]);
  const postings = await postingsMetric(db, emptyFilter());
  assert.deepEqual([postings.data.total, postings.base], [4, 1]);
  assert.match(postings.notes.join(' '), /3 jobs come only from downloads that asked for beginners/);

  // A load for all levels that sees one of them again puts it into the wide sample.
  await load([junior(1)], false);
  data = await figures();
  assert.deepEqual([data.entry.count, data.entry.base, data.narrow], [1, 2, 2]);
  // Seeing it again in a beginners-only download takes it out of nothing.
  await load([junior(1)], true);
  assert.equal((await figures()).narrow, 2);
});
