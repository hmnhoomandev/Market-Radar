// AI Radar's Grains (docs/radar-plan.md E10): the grains of every figure count the same jobs as the tool that made
// the figure, for each scene, on a generated demo database. Generated postings only.

import { test } from 'node:test';
import { fillShape } from '../app/radar/_grains/places';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { metricSource } from '../lib/metrics/index';
import { searchQuery } from '../lib/query';
import { grainData } from '../lib/radar/grain-data';
import { grainCount, GRAINS_PATH, pageGrains, type GrainData } from '../lib/radar/grains';
import { runTool, type ToolContext } from '../lib/radar/tools';
import type { FigureDraft } from '../lib/radar/types';
import { buildDemo } from '../lib/sources/demo';

async function grainsOf(context: ToolContext, figure: FigureDraft | undefined): Promise<GrainData> {
  const href = figure?.grains ?? '';
  assert.ok(href.startsWith(`${GRAINS_PATH}?`), 'every figure says where its grains are');
  const data = await grainData(context.db, searchQuery(new URL(href, 'http://site.local').searchParams));
  assert.notEqual(typeof data, 'string', String(data));
  return data as GrainData;
}

test('the grains count the jobs the tools count', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-grains-'));
  t.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 600 });
  const context: ToolContext = { db, source: await metricSource(db) };
  const run = async (name: string, args: Record<string, unknown>) => {
    const outcome = await runTool(context, name, args);
    return { result: outcome.result as Record<string, unknown> & { rows?: { label: string; jobs: number }[] }, figure: outcome.figures[0] };
  };

  // Key figures, also with beginners filtered: the shares count over the jobs without their own filter.
  for (const filter of [{}, { canton: ['ZH'] }, { beginners: true }]) {
    const { result, figure } = await run('key_figures', { filter });
    const data = await grainsOf(context, figure);
    assert.equal(data.scene, 'all');
    const share = (key: string) => result[key] as { jobs: number };
    assert.equal(grainCount(data, 'IT jobs'), result.it_jobs, `IT jobs, ${JSON.stringify(filter)}`);
    assert.equal(grainCount(data, 'Open to beginners'), share('open_to_beginners').jobs, `beginners, ${JSON.stringify(filter)}`);
    assert.equal(grainCount(data, 'For our learners'), share('for_our_learners').jobs, `learners, ${JSON.stringify(filter)}`);
  }

  // Count by: cantons on the map (a job in two cantons counts in both), other dimensions as bars, also those where
  // a job has several values (programming languages): it then has a grain in each of its bars.
  for (const [dimension, scene] of [['canton', 'map'], ['role', 'groups'], ['plang', 'groups'], ['exp', 'groups']] as const) {
    const { result, figure } = await run('count_by', { dimension, top: 25, filter: { beginners: dimension === 'plang' } });
    const data = await grainsOf(context, figure);
    assert.equal(data.scene, scene);
    assert.ok(result.rows!.length > 2);
    for (const row of result.rows!) assert.equal(grainCount(data, row.label), row.jobs, `${dimension}: ${row.label}`);
    assert.ok(data.jobs.every(job => job.at >= 0 && job.at < data.places.length), 'every grain has a place');
    assert.equal(new Set(data.jobs.map(job => job.id)).size, data.jobs.length, 'every grain has its own id');
    if (scene === 'groups') {
      assert.deepEqual(data.places.map(place => place.label), result.rows!.map(row => row.label), 'the bars are the rows of the figure');
      assert.equal(data.base, result.total_jobs);
      assert.equal(data.repeats, dimension === 'plang');
    }
  }

  // Trend: the jobs per month, all of them and for each group.
  const trend = await run('trend', { dimension: 'role' });
  const months = await grainsOf(context, trend.figure);
  assert.equal(months.scene, 'months');
  const series = trend.result.series as { label: string; postings_created_per_month: number[] }[];
  (trend.result.postings_created_per_month as number[]).forEach((count, at) => assert.equal(grainCount(months, 'All jobs', { at }), count, `month ${at}`));
  for (const line of series) line.postings_created_per_month.forEach((count, at) => assert.equal(grainCount(months, line.label, { at }), count, `${line.label}, month ${at}`));

  // What to learn: the technologies of the beginner jobs (the first side).
  const learn = await run('what_to_learn', {});
  const skill = await grainsOf(context, learn.figure);
  assert.equal(skill.scene, 'groups');
  assert.equal(skill.base, learn.result.beginner_jobs);
  const technologies = learn.result.technologies as { label: string; beginner_jobs: number }[];
  assert.ok(technologies.length > 0);
  assert.deepEqual(skill.places.map(place => place.label), technologies.map(row => row.label));
  for (const row of technologies) assert.equal(grainCount(skill, row.label), row.beginner_jobs, row.label);

  // Rising and falling: the postings of both periods, and of each skill in each.
  const rising = await run('rising_and_falling', { months: 6 });
  const compare = await grainsOf(context, rising.figure);
  assert.equal(compare.scene, 'compare');
  assert.match(rising.figure!.grains!, /trend=6/);
  assert.deepEqual(compare.totals, [rising.result.postings_before, rising.result.postings_now]);
  const changes = [...(rising.result.rising_skills as never[]), ...(rising.result.falling_skills as never[]).slice(0, 3)] as { label: string; postings_before: number; postings_now: number }[];
  assert.ok(changes.length > 0, 'the demo data has rising or falling skills');
  for (const row of changes) {
    assert.equal(grainCount(compare, row.label, { side: 0 }), row.postings_before, `${row.label} before`);
    assert.equal(grainCount(compare, row.label, { side: 1 }), row.postings_now, `${row.label} now`);
  }

  // The stage before any answer: the page's filter in one cloud; unknown scenes are refused.
  const page = await grainData(db, searchQuery(new URL(pageGrains('/builder?x=role&canton=ZH'), 'http://site.local').searchParams));
  assert.equal(typeof page !== 'string' && page.scene, 'all');
  assert.equal(await grainData(db, { grains: 'galaxy' }), 'Unknown scene.');
  assert.equal(await grainData(db, { grains: 'groups' }), 'Groups need a dimension.');
});

test('grains fill the shape of a canton from its middle, closer together when there are many', () => {
  const square = 'M0,0L100,0L100,100L0,100Z';
  const inside = (points: { x: number; y: number }[]) => points.every(point => point.x > 0 && point.x < 100 && point.y > 0 && point.y < 100);
  const few = fillShape(square, { x: 50, y: 50 }, 5, 10);
  assert.equal(few.step, 10);
  assert.equal(few.points.length, 5);
  assert.ok(inside(few.points) && few.points.every(point => Math.hypot(point.x - 50, point.y - 50) < 16), 'a few gather in the middle');
  const many = fillShape(square, { x: 50, y: 50 }, 800, 10);
  assert.ok(many.step < 4 && many.points.length === 800 && inside(many.points));
  assert.equal(new Set(many.points.map(point => `${point.x}:${point.y}`)).size, 800, 'no two on the same spot');
  const holed = fillShape(`${square}M20,20L80,20L80,80L20,80Z`, { x: 50, y: 50 }, 50, 5);
  assert.ok(holed.points.every(point => point.x <= 20 || point.x >= 80 || point.y <= 20 || point.y >= 80), 'a hole stays empty');
});
