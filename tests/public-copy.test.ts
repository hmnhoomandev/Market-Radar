import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database, demoDatabase, type Connection } from '../lib/data/db';
import { copyPublic, exportSnapshot, restoreSnapshot } from '../lib/data/public-copy';
import { emptyFilter } from '../lib/metrics/filter';
import { filterOptions } from '../lib/metrics/explorer';
import { withoutJobs } from '../lib/radar/engine';
import { overviewMetrics } from '../lib/metrics/insights';
import { buildDemo } from '../lib/sources/demo';

const count = async (db: Connection, sql: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`)).rows[0].n;

test('guests get a copy of the Headcount Labs jobs and nothing else', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-public-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  await closeDatabase();
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'real');
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'guest');
  const real = await database(), guest = await demoDatabase();
  assert.equal(await copyPublic(real, guest), false, 'nothing to copy yet');

  // Generated postings stand in for two sources: every third job is from Headcount Labs, the rest from another.
  await buildDemo(real, { asOf: '2026-12-09', jobs: 90 });
  await real.query(`UPDATE radar_jobs SET source = CASE WHEN ('x' || substr(md5(id), 1, 4))::bit(16)::int % 3 = 0 THEN 'headcountlabs' ELSE 'x28' END,
    url = 'https://example.org/job', text_clean = 'the whole posting'`);
  await real.query("UPDATE radar_pipeline_runs SET source = 'headcountlabs' WHERE kind = 'ingest'");
  await real.query("UPDATE radar_job_skills SET evidence = 'a quote' WHERE origin = 'ai'");
  await buildDemo(guest, { asOf: '2026-12-09', jobs: 40 });

  const expected = await count(real, "radar_universe WHERE source = 'headcountlabs'");
  assert.ok(expected > 10);
  assert.equal(await copyPublic(real, guest), true);
  assert.equal(await count(guest, 'radar_universe'), expected);
  assert.equal(await count(guest, "radar_jobs WHERE source <> 'headcountlabs'"), 0, 'the other source and the demo are gone');
  assert.equal(await count(guest, "radar_jobs WHERE url IS NOT NULL OR text_clean IS NOT NULL OR title <> 'IT job'"), 0);
  assert.equal(await count(guest, 'radar_job_skills WHERE evidence IS NOT NULL'), 0);
  assert.equal(await count(guest, 'radar_job_languages WHERE evidence IS NOT NULL'), 0);
  assert.equal(await count(guest, 'radar_companies c WHERE NOT EXISTS (SELECT 1 FROM radar_jobs j WHERE j.company_id = c.id)'), 0);

  const metrics = await overviewMetrics(guest, emptyFilter());
  assert.equal(metrics.postings.data.total, expected);
  assert.deepEqual([metrics.postings.source.label, metrics.postings.source.asOf], ['Headcount Labs', '2026-12-09']);
  assert.deepEqual((await filterOptions(guest)).source, [], 'one source, so no source filter');

  const snapshot = await exportSnapshot(real);
  await guest.query('DELETE FROM radar_jobs');
  await restoreSnapshot(guest, snapshot);
  await restoreSnapshot(guest, snapshot);
  assert.equal(await count(guest, 'radar_universe'), expected);
  assert.equal(await count(guest, "radar_jobs WHERE source <> 'headcountlabs' OR url IS NOT NULL OR text_clean IS NOT NULL OR title <> 'IT job'"), 0);

  // A change in the real database reaches the copy; nothing new leaves it as it is.
  await real.query("UPDATE radar_jobs SET excluded_reason = 'other' WHERE id = (SELECT id FROM radar_universe WHERE source = 'headcountlabs' ORDER BY id LIMIT 1)");
  assert.equal(await copyPublic(real, guest), true);
  assert.equal(await count(guest, 'radar_universe'), expected - 1);
});

test('figures for a visitor without job lists keep their numbers and lose the links to jobs', () => {
  const figure = withoutJobs({
    kind: 'bars', title: 't', note: 'n', unit: 'jobs', more: 0, rows: [{ label: 'a', value: 1, share: 1, href: '/jobs?canton=ZH' }],
    links: [{ label: 'Open in Builder', href: '/builder?x=role' }, { label: 'Show jobs', href: '/jobs' }],
  });
  assert.ok(figure.kind === 'bars' && figure.rows[0].href === null && figure.rows[0].value === 1);
  assert.deepEqual(figure.links.map(link => link.label), ['Open in Builder']);
});
