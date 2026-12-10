// The demo dataset (docs/restructure-plan.md R4): generated, reproducible, consistent with our catalogues, and
// read by the dashboard with the same queries as the real data. Uses only generated postings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { allMetrics } from '../lib/metrics';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import { filterOptions } from '../lib/metrics/explorer';
import { generateDemo } from '../lib/sources/demo/generate';
import { buildDemo, ensureDemo } from '../lib/sources/demo';
import { families, occupations, softSkills } from '../lib/sources/demo/profiles';
import { readCatalogues } from '../lib/taxonomy/catalogues';

test('the generator is reproducible and stays inside the catalogues', async () => {
  const first = generateDemo({ asOf: '2026-12-09', jobs: 120 });
  assert.deepEqual(generateDemo({ asOf: '2026-12-09', jobs: 120 }), first, 'same seed, same postings');
  assert.notDeepEqual(generateDemo({ asOf: '2026-12-09', jobs: 120, seed: 7 }).jobs, first.jobs, 'another seed, other postings');
  assert.equal(first.jobs.length, 120);

  const config = await readCatalogues();
  const tech = new Set(config.tech.map(row => row.id));
  const soft = new Set(config.softSkills.map(row => row.id));
  const roleFamilies = new Map(config.roleFamilies.map(row => [row.id, row]));
  const cantons = new Set(config.cantons.map(row => row.code));
  const education = new Set(config.education.map(row => row.id));
  for (const [id, profile] of Object.entries(families)) {
    assert.equal(roleFamilies.get(id)?.is_it, 'true', `${id} is an IT family`);
    for (const skill of Object.keys(profile.skills)) assert.ok(tech.has(skill), `${id}: ${skill} is in tech-skills.csv`);
    for (const skill of Object.keys(profile.soft ?? {})) assert.ok(soft.has(skill), `${id}: ${skill} is in soft-skills.csv`);
    for (const [key] of profile.occupations) if (key) assert.ok(occupations[key], `${id}: occupation ${key} is listed`);
  }
  for (const skill of Object.keys(softSkills)) assert.ok(soft.has(skill), `${skill} is in soft-skills.csv`);

  for (const job of first.jobs) {
    assert.ok(job.created_at.slice(0, 10) <= '2026-12-09' && job.first_seen <= job.last_seen, `${job.id} is not created after the as-of date`);
    assert.ok(!job.education_level_id || education.has(job.education_level_id));
    assert.equal(job.via_agency, job.agency_reason !== null);
    const evidence = [...first.hardSkills, ...first.languages].filter(row => row.job_id === job.id && row.evidence).map(row => row.evidence!);
    for (const quote of evidence) assert.ok(job.text_clean.includes(quote), `${job.id}: "${quote}" is quoted from the text`);
  }
  for (const location of first.locations) assert.ok(cantons.has(location.canton));
  const companies = new Map(first.companies.map(company => [company.id, company]));
  for (const job of first.jobs) assert.equal(companies.get(job.company_id)?.is_agency, job.via_agency, 'agency jobs come from agencies');
});

test('the demo database feeds the same metrics as the real one', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-demo-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await ensureDemo(db);
  const filter = emptyFilter();
  const metrics = await allMetrics(db, filter);
  assert.equal(metrics.postings.source.source, 'demo');
  assert.match(metrics.postings.source.label, /demo/);
  assert.equal(metrics.postings.source.asOf?.length, 10);
  assert.ok(metrics.postings.data.total >= 800, 'the default demo is large enough for the trend panel');
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_jobs WHERE source <> 'demo'")).rows[0].n, 0, 'only demo postings');
  assert.ok(metrics.cantons.data.cantons.some(row => row.code === 'ZH' && row.count > 0));
  assert.ok(metrics.hardSkills.data.rows.length > 5, 'skills are inferred up to their categories');
  assert.equal(metrics.trends.data.status, 'ok');
  const changes = [metrics.trends.data.roles, metrics.trends.data.skills].flatMap(group => [...group.rising, ...group.falling]);
  assert.ok(changes.length > 0, 'something rises or falls');

  // Drill-down works on demo ids too.
  const zurich = await readFilter(db, { canton: 'ZH', role: 'rf:software-developer' });
  assert.deepEqual(zurich.dropped, []);
  assert.ok((await allMetrics(db, zurich)).postings.data.total > 0);

  // "For our learners": beginner jobs without German above B1 (docs/insights-plan.md I5).
  const learners = await readFilter(db, { reach: '1' });
  assert.equal(learners.reach, true);
  const reachable = (await allMetrics(db, learners)).postings.data.total;
  const beginners = (await allMetrics(db, await readFilter(db, { entry: '1' }))).postings.data.total;
  assert.ok(reachable > 0 && reachable < beginners, 'learners see some, but not all, beginner jobs');
  const blocked = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM radar_universe u
    JOIN radar_job_languages_resolved r ON r.job_id = u.id AND r.language = 'de' AND r.requirement <> 'preferred'
    WHERE u.is_entry_level AND (r.min_level IS NULL OR r.min_level NOT IN ('A1', 'A2', 'B1'))`)).rows[0].n;
  assert.ok(blocked > 0 && reachable <= beginners - 1, 'German above B1 or without a level keeps a beginner job out');

  // The "+ Canton", "+ Employer", ... selects offer only values with jobs, and an empty pick is not an error.
  const options = await filterOptions(db);
  assert.ok(options.canton.some(option => option.value === 'ZH') && options.company.length > 10 && options.month.length >= 12);
  assert.ok(options.occ.every(group => group.key.startsWith('rf:') && group.options.length > 0));
  assert.ok(options.skill.some(group => group.options.some(option => option.value === 'tech:python')));
  assert.deepEqual((await readFilter(db, { canton: '' })).dropped, []);

  // A rebuild replaces the postings instead of adding to them.
  const report = await buildDemo(db, { asOf: '2026-12-01', jobs: 200 });
  assert.equal(report.jobs, 200);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_universe')).rows[0].n, 200);
  assert.equal((await allMetrics(db, filter)).postings.source.asOf, '2026-12-01');
});

test('the demo build leaves planner statistics, and a database without them gets them when opened', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-statistics-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const analysed = async () => (await (await demoDatabase()).query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_stats WHERE schemaname = 'public' AND tablename = 'radar_jobs'")).rows[0].n > 0;
  await buildDemo(await demoDatabase(), { asOf: '2026-12-01', jobs: 120 });
  assert.ok(await analysed(), 'analysed after the build');
  await (await demoDatabase()).query('DELETE FROM pg_statistic');
  assert.equal(await analysed(), false);
  await closeDatabase();
  assert.ok(await analysed(), 'analysed again when opened, as a database filled before this change');
});
