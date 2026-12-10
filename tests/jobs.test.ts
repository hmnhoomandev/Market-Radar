// Jobs (docs/restructure-plan.md, /jobs and /jobs/[id]) on a small generated demo database: the list holds
// exactly the jobs the Overview counts, pages and order work, the CSV is safe to open, and a posting shows each
// value with its origin and a quote taken from its text. Generated postings only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { postingsMetric } from '../lib/metrics';
import { emptyFilter } from '../lib/metrics/filter';
import { jobDetail, jobList, jobPath, jobsCsv, PAGE_SIZE, readJobsState } from '../lib/metrics/jobs';
import { buildDemo } from '../lib/sources/demo';

test('jobs state falls back to safe defaults', () => {
  assert.deepEqual(readJobsState({}), { page: 1, sort: 'newest', job: null });
  assert.deepEqual(readJobsState({ page: '3', sort: 'oldest', job: 'demo:0001' }), { page: 3, sort: 'oldest', job: 'demo:0001' });
  assert.deepEqual(readJobsState({ page: '-2', sort: 'random' }), { page: 1, sort: 'newest', job: null });
  assert.deepEqual(readJobsState({ page: '1.5' }), { page: 1, sort: 'newest', job: null });
  assert.equal(jobPath('demo:0001'), '/jobs/demo%3A0001');
});

test('job list, CSV and posting', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-jobs-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 120 });

  // The list holds as many jobs as the Overview counts, for any filter.
  for (const filter of [emptyFilter(), { ...emptyFilter(), entry: true }, { ...emptyFilter(), canton: ['ZH', 'unknown'], excludeAgencies: true }]) {
    const list = await jobList(db, filter);
    assert.equal(list.total, (await postingsMetric(db, filter)).data.total);
    assert.equal(list.rows.length, Math.min(PAGE_SIZE, list.total));
  }

  // Pages: the last page holds the rest, a page past the end shows the last page, and the order holds.
  const all = await jobList(db, emptyFilter());
  assert.equal(all.pages, Math.ceil(120 / PAGE_SIZE));
  const last = await jobList(db, emptyFilter(), { page: 99 });
  assert.equal(last.page, all.pages);
  assert.equal(last.first, (all.pages - 1) * PAGE_SIZE + 1);
  assert.equal(last.rows.length, 120 - (all.pages - 1) * PAGE_SIZE);
  const dates = all.rows.map(row => row.created);
  assert.deepEqual(dates, [...dates].sort().reverse(), 'newest first');
  const oldest = await jobList(db, emptyFilter(), { sort: 'oldest' });
  assert.ok(oldest.rows[0].created <= all.rows[0].created);
  assert.deepEqual(oldest.rows.map(row => row.created), [...oldest.rows.map(row => row.created)].sort(), 'oldest first');

  // CSV: one line per job; the original link only for staff; a title that looks like a formula stays text.
  const target = all.rows[0].id;
  await db.query("UPDATE radar_jobs SET title = '=HYPERLINK(\"http://example.invalid\")' WHERE id = $1", [target]);
  const guest = await jobsCsv(db, emptyFilter(), { withUrl: false });
  const lines = guest.trim().split('\r\n');
  assert.equal(lines.length, 121);
  assert.ok(!lines[0].includes('Original posting'));
  assert.ok((await jobsCsv(db, emptyFilter(), { withUrl: true })).split('\r\n')[0].endsWith('Original posting'));
  assert.ok(lines.some(line => line.startsWith(`${target},"'=HYPERLINK(""http://example.invalid"")"`)), 'formula escaped');

  // A posting: every field with its origin; each quote is part of the posting text.
  const id = all.rows[1].id;
  const job = await jobDetail(db, id);
  assert.ok(job);
  assert.equal(job.fields.length, 8);
  assert.equal(job.excluded, null);
  const text = (await db.query<{ text: string }>("SELECT title || ' ' || text_clean AS text FROM radar_jobs WHERE id = $1", [id])).rows[0].text;
  for (const field of job.fields) {
    if (field.value === null) assert.equal(field.origin, 'none', field.field);
    if (field.quote) assert.ok(text.includes(field.quote), `${field.field} quote is in the text`);
  }
  const family = (await db.query<{ label: string }>('SELECT f.label_en AS label FROM radar_jobs j JOIN radar_role_family_catalog f ON f.id = j.role_family_id WHERE j.id = $1', [id])).rows[0].label;
  assert.equal(job.fields.find(field => field.field === 'role_family')?.value, family);
  assert.ok(job.hardSkills.length > 0);
  for (const skill of job.implied) assert.ok(skill.from.length > 0 && skill.from.every(label => !label.includes(':')), 'implied from skill labels');
  for (const language of job.languages) if (language.quote) assert.ok(text.includes(language.quote), 'language quote is in the text');
  assert.equal(await jobDetail(db, 'demo:none'), null);

  // A job moved out of IT leaves the list but still opens, with the reason.
  await db.query('UPDATE radar_jobs SET is_it = false WHERE id = $1', [id]);
  assert.equal((await jobList(db, emptyFilter())).total, 119);
  const moved = await jobDetail(db, id);
  assert.equal(moved?.excluded, 'not_it');
  assert.equal(moved?.fields.find(field => field.field === 'is_it')?.value, 'No');
});
