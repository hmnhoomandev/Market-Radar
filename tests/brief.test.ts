// The brief for coaches (docs/insights-plan.md I12) on a generated demo database. Generated postings only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { BRIEF_CAVEAT, briefMetric, briefPeriod, briefText } from '../lib/metrics/brief';
import { pulseMetric } from '../lib/metrics/pulse';
import { emptyFilter } from '../lib/metrics/filter';
import { jobList, readJobsState } from '../lib/metrics/jobs';
import { buildDemo } from '../lib/sources/demo';

test('the period of the brief', () => {
  const filter = emptyFilter();
  assert.deepEqual(briefPeriod(filter, '2026-12-09'), { from: '2026-11', to: '2026-11', lastComplete: '2026-11' }, 'the last complete month');
  assert.deepEqual(briefPeriod({ ...filter, from: '2026-07', to: '2026-07' }, '2026-12-09'), { from: '2026-07', to: '2026-07', lastComplete: '2026-11' });
  assert.deepEqual(briefPeriod({ ...filter, from: '2026-07', to: '2026-09' }, '2026-12-09').to, '2026-09', 'a selected period stays');
  assert.deepEqual(briefPeriod({ ...filter, to: '2026-08' }, '2026-12-09').from, '2026-08', 'an end alone is one month');
  assert.equal(briefPeriod({ ...filter, from: '2026-12' }, '2026-12-09').to, '2026-12', 'a start in the month in progress');
  assert.equal(briefPeriod(filter, '2026-01-15').from, '2025-12', 'across the turn of the year');
});

test('the brief follows the month and the filter, and its text says the same', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-brief-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 600 });

  const brief = await briefMetric(db, emptyFilter());
  assert.equal(brief.period.from, '2026-11');
  assert.equal(brief.months.length, 12);
  assert.equal(brief.months[0], '2026-11', 'newest month first');
  assert.equal(brief.selection, 'all IT jobs');
  const total = brief.figures.jobs.total;
  assert.ok(total > 0, 'the demo has postings in the last complete month');
  // The count is the Jobs list of the same month, so "Show the jobs" lists exactly these.
  const listed = await jobList(db, { ...emptyFilter(), from: '2026-11', to: '2026-11' }, readJobsState({}));
  assert.equal(total, listed.total);

  assert.ok(brief.roles.length > 0 && brief.roles.length <= 5);
  assert.ok(brief.technologies.length > 0 && brief.technologies.length <= 8);
  for (const list of [brief.roles, brief.technologies]) {
    for (const row of list) assert.ok(row.jobs <= total && row.share === row.jobs / total, `${row.label} is a share of the month`);
    assert.deepEqual(list.map(row => row.jobs), [...list.map(row => row.jobs)].sort((a, b) => b - a), 'largest first');
  }
  assert.ok(brief.employers.rows.length <= 5);
  for (const row of brief.learn.rows) assert.ok(row.count <= brief.learn.base);

  // A filter narrows every part; the selection names it, without the month.
  const zurich = await briefMetric(db, { ...emptyFilter(), canton: ['ZH'], entry: true, from: '2026-10', to: '2026-10' });
  assert.equal(zurich.period.label, 'Oct 2026');
  assert.match(zurich.selection, /Zürich · open to beginners/);
  const zurichJobs = await jobList(db, { ...emptyFilter(), canton: ['ZH'], entry: true, from: '2026-10', to: '2026-10' }, readJobsState({}));
  assert.equal(zurich.figures.jobs.total, zurichJobs.total);

  const pulse = await pulseMetric(db, emptyFilter(), 'ten-day');
  assert.ok(pulse);
  assert.equal(pulse.end, '2026-12-09');
  assert.equal(pulse.start, '2026-11-30');
  assert.equal(pulse.daily.length, 10);
  const totals = await db.query<{ jobs: number; prior: number }>(`SELECT
    count(*) FILTER (WHERE created_at AT TIME ZONE 'Europe/Zurich' >= '2026-11-30'::date)::int AS jobs,
    count(*) FILTER (WHERE created_at AT TIME ZONE 'Europe/Zurich' < '2026-11-30'::date)::int AS prior
    FROM radar_universe WHERE (created_at AT TIME ZONE 'Europe/Zurich')::date BETWEEN '2026-11-20' AND '2026-12-09'`);
  assert.equal(pulse.jobs, totals.rows[0].jobs);
  assert.equal(pulse.previous, totals.rows[0].prior);
  const cityPulse = await pulseMetric(db, { ...emptyFilter(), canton: ['ZH'] }, 'ten-day');
  assert.ok(cityPulse && cityPulse.jobs <= pulse.jobs);

  const text = briefText(brief);
  assert.match(text, /^Market Radar brief · Nov 2026 · all IT jobs/);
  assert.ok(text.includes(`New IT postings: ${total}`));
  assert.ok(text.includes(`1. ${brief.roles[0].label}: ${brief.roles[0].jobs}`), 'the first role with its count');
  assert.ok(text.endsWith(BRIEF_CAVEAT));
});
