// The Overview's key figures, insight cards and technologies panel (docs/insights-plan.md I1–I8) on a generated
// demo database. Generated postings only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import {
  comparedPeriods, overviewMetrics, percentChange, pointChange, postingGaps, PROGRAMMING, SQL,
} from '../lib/metrics/insights';
import { buildDemo } from '../lib/sources/demo';

test('the compared periods and the changes', () => {
  const filter = emptyFilter();
  assert.deepEqual(comparedPeriods(filter, '2026-12-09'), {
    now: { from: '2026-09', to: '2026-11' }, before: { from: '2026-06', to: '2026-08' }, selected: false,
  }, 'the last 3 complete months against the 3 before');
  assert.deepEqual(comparedPeriods({ ...filter, from: '2026-01', to: '2026-02' }, '2026-12-09'), {
    now: { from: '2026-01', to: '2026-02' }, before: { from: '2025-11', to: '2025-12' }, selected: true,
  }, 'a selected period against the same length before it');
  assert.equal(percentChange({ now: 30, before: 20 }), 0.5);
  assert.equal(percentChange({ now: 30, before: 5 }), null, 'too few before');
  assert.equal(pointChange({ now: 0.3, before: 0.2, baseNow: 40, baseBefore: 40 })?.toFixed(2), '0.10');
  assert.equal(pointChange({ now: 0.3, before: 0.2, baseNow: 40, baseBefore: 9 }), null, 'a base below 10 is not compared');
});

test('key figures, insight cards and technologies follow the filter', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-insights-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 600 });

  const all = await overviewMetrics(db, emptyFilter());
  const { highlights, insights, technologies } = all;
  assert.equal(highlights.data.jobs.total, all.postings.data.total);
  assert.equal(highlights.data.entry.count, all.postings.data.entry, 'the same beginner count as M1');
  const direct = (await db.query<{ n: number }>('SELECT count(DISTINCT company_id)::int AS n FROM radar_universe WHERE NOT via_agency')).rows[0].n;
  assert.equal(highlights.data.employers.total, direct, 'employers are direct employers');

  // The level bar: every level listed, adding up to its base, and unchanged by its own filter.
  const { levels } = highlights.data;
  assert.deepEqual(levels.rows.map(row => row.level), ['junior', 'middle', 'senior', 'unknown']);
  assert.equal(levels.rows.reduce((sum, row) => sum + row.count, 0), levels.base);
  assert.ok(levels.base > 0 && levels.base <= all.postings.data.total);
  const junior = await overviewMetrics(db, await readFilter(db, { level: 'junior' }));
  assert.deepEqual(junior.highlights.data.levels, levels);

  // Programming languages, with SQL; tools without methods.
  const languageIds = technologies.data.rows.map(row => row.id);
  assert.ok(languageIds.includes('tech:python'));
  assert.ok(technologies.data.rows.every(row => row.ancestors.includes(PROGRAMMING) || row.id === SQL));
  const sql = technologies.data.rows.find(row => row.id === SQL);
  if (sql) assert.equal(sql.label, 'SQL');
  const tools = await overviewMetrics(db, await readFilter(db, { tech: 'tools' }));
  assert.equal(tools.technologies.data.view, 'tools');
  assert.ok(tools.technologies.data.rows.length > 5);
  assert.ok(tools.technologies.data.rows.every(row => !row.ancestors.includes('tech:cat-methods')), 'methods are not tools');

  // A chosen tool is no programming language: the list of languages follows it, the list of tools keeps the others.
  const [tool] = tools.technologies.data.rows;
  const byTool = await overviewMetrics(db, await readFilter(db, { skill: tool.id }));
  assert.equal(byTool.technologies.base, byTool.postings.data.total);
  assert.ok(byTool.technologies.data.rows.every(row => row.count <= byTool.postings.data.total));
  assert.equal((await overviewMetrics(db, await readFilter(db, { skill: tool.id, tech: 'tools' }))).technologies.base, all.postings.data.total);

  // What to learn: counted in beginner jobs, compared with all jobs; a filtered skill is left out.
  const learn = insights.data.learn;
  assert.equal(learn.status, 'ok');
  assert.equal(learn.base, all.postings.data.entry);
  assert.ok(learn.rows.length === 3 && learn.rows[0].count >= learn.rows[1].count);
  const top = learn.rows[0];
  const withTop = await overviewMetrics(db, await readFilter(db, { skill: top.id }));
  assert.ok(!withTop.insights.data.learn.rows.some(row => row.id === top.id), 'what to learn next to the filtered skill');
  assert.ok(withTop.highlights.data.jobs.total < all.postings.data.total);

  // Who hires beginners: direct employers only, and the company filter does not hide the ranking.
  const [employer] = insights.data.beginnerEmployers.rows;
  assert.ok(employer && employer.count > 0);
  const filtered = await overviewMetrics(db, await readFilter(db, { company: employer.id }));
  assert.equal(filtered.insights.data.beginnerEmployers.rows[0].id, employer.id);

  // The gaps that moved to the Quality page.
  const gaps = await postingGaps(db);
  assert.equal(gaps.jobs, all.postings.data.total);
  assert.equal(gaps.entryUnclear, all.postings.data.unknown);
});
