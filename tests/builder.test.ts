// The Builder (docs/restructure-plan.md R7) on a small generated demo database: groups add up, a group's
// "open jobs" filter selects exactly that group, and the CSV matches the page. Generated postings only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { postingsMetric } from '../lib/metrics';
import { builderCsv, builderQuery, builderTable, builderTrend, dimensionKeys, groupFilter, pickGroups, readBuilderState } from '../lib/metrics/builder';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import { buildDemo } from '../lib/sources/demo';

test('builder state falls back to safe defaults', () => {
  const base = { count: 'jobs', top: null, sort: 'jobs' } as const;
  assert.deepEqual(readBuilderState({}), { x: 'role', by: null, view: 'bars', ...base });
  assert.deepEqual(readBuilderState({ x: 'canton', by: 'canton' }), { x: 'canton', by: null, view: 'bars', ...base }, 'no split by itself');
  assert.deepEqual(readBuilderState({ x: 'nope', by: 'lang', view: 'pie', count: 'share', top: '7', sort: 'size' }),
    { x: 'role', by: 'lang', view: 'heat', ...base, count: 'share' });
  const full = readBuilderState({ x: 'plang', by: 'reach', view: 'profile', count: 'column', top: '25', sort: 'name' });
  assert.deepEqual(full, { x: 'plang', by: 'reach', view: 'profile', count: 'column', top: 25, sort: 'name' });
  assert.deepEqual(readBuilderState(builderQuery(full)), full, 'the address holds the whole question');

  // The groups a chart shows: the largest, then in the chosen order; months keep theirs.
  const group = (key: string, jobs: number, other = false) => ({ key, label: key, other, sort: null, jobs });
  const groups = [group('b', 5), group('a', 9), group('other', 50, true), group('c', 1)];
  assert.deepEqual(pickGroups('role', groups, 2, 'jobs').map(g => g.key), ['a', 'b'], 'remainders come last');
  assert.deepEqual(pickGroups('role', [...groups, group('rf:other-it', 7, true)], 3, 'jobs').map(g => g.key), ['a', 'rf:other-it', 'b'],
    'Other IT stands where its number puts it');
  assert.deepEqual(pickGroups('role', groups, 3, 'name', false).map(g => g.key), ['a', 'b', 'c']);
  assert.deepEqual(pickGroups('month', [group('2026-01', 1), group('2026-02', 9), group('2026-03', 5)], 2, 'name').map(g => g.key), ['2026-02', '2026-03']);
});

test('builder counts, drill-down filters and CSV', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-builder-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 300 });
  const filter = emptyFilter();

  // Every dimension runs, alone and split by role; single-valued dimensions add up to the total.
  for (const x of dimensionKeys) {
    const table = await builderTable(db, filter, x, x === 'role' ? 'canton' : 'role');
    assert.equal(table.total, 300, x);
    if (['role', 'langset', 'company', 'exp', 'edu', 'entry', 'agency', 'month'].includes(x)) {
      assert.equal(table.rows.reduce((sum, row) => sum + row.jobs, 0), 300, `${x} groups add up to all jobs`);
    }
    for (const row of table.rows) {
      const cells = table.cells.filter(cell => cell.x === row.key);
      assert.ok(cells.every(cell => cell.count <= row.jobs), `${x}: a cell never exceeds its row`);
    }
  }

  // "Open jobs" for a cell selects exactly the cell's jobs.
  const table = await builderTable(db, filter, 'role', 'canton');
  const cell = [...table.cells].sort((a, b) => b.count - a.count)[0];
  const drill = groupFilter(filter, 'role', cell.x, { dimension: 'canton', key: cell.y });
  assert.ok(drill);
  assert.equal((await postingsMetric(db, drill)).data.total, cell.count);
  const skills = await builderTable(db, filter, 'category', 'tool');
  const pair = [...skills.cells].sort((a, b) => b.count - a.count)[0];
  const both = groupFilter(filter, 'category', pair.x, { dimension: 'tool', key: pair.y })!;
  assert.equal(both.skillMatch, 'all');
  assert.equal((await postingsMetric(db, both)).data.total, pair.count, 'two skill dimensions combine with "all of them"');

  // Groups the filter cannot express get no link.
  assert.equal(groupFilter(filter, 'entry', 'no'), null);
  assert.equal(groupFilter(filter, 'agency', 'agency'), null);
  const zurich = await readFilter(db, { canton: 'ZH' });
  assert.equal(groupFilter(zurich, 'canton', 'BE'), null, 'a Bern column under a Zürich filter holds jobs listed in both');
  assert.deepEqual(groupFilter(zurich, 'canton', 'ZH')?.canton, ['ZH']);

  // Trend: months up to the last complete month; series are the largest groups.
  const trend = await builderTrend(db, filter, 'role');
  assert.equal(trend.months.at(-1), '2026-11');
  assert.equal(trend.months.length, 12);
  assert.ok(trend.series.length > 0 && trend.series.length <= 4);

  // New dimensions: programming languages (with SQL) and "for our learners".
  const languages = await builderTable(db, filter, 'plang', null);
  assert.ok(languages.rows.some(row => row.key === 'tech:python'));
  assert.ok(languages.rows.every(row => row.key !== 'tech:sql' || row.label === 'SQL'));
  const reach = await builderTable(db, filter, 'reach', null);
  const reachable = reach.rows.find(row => row.key === 'yes')!;
  assert.equal(reachable.label, 'For our learners');
  assert.equal((await postingsMetric(db, groupFilter(filter, 'reach', 'yes')!)).data.total, reachable.jobs);
  assert.equal(groupFilter(filter, 'reach', 'no'), null);

  // CSV: a header and one line per group.
  const csv = await builderCsv(db, filter, readBuilderState({ x: 'role' }));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'Role family,Jobs,Share of jobs');
  assert.equal(lines.length, (await builderTable(db, filter, 'role', null)).rows.length + 1);
  const companies = await builderCsv(db, filter, readBuilderState({ x: 'company', by: 'role' }));
  assert.ok(companies.includes('"Jet d\'Eau Systèmes SA"') || companies.includes("Jet d'Eau Systèmes SA"), 'employer names pass through');
  assert.ok(companies.split('\r\n')[0].endsWith('Share of row,Share of column'));
});

test('every pair of dimensions counts consistently', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-pairs-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 160 });
  const filter = emptyFilter();
  for (const x of dimensionKeys) {
    for (const by of dimensionKeys) {
      if (by === x) continue;
      const table = await builderTable(db, filter, x, by);
      const rows = new Map(table.rows.map(row => [row.key, row]));
      const columns = new Map(table.columns.map(column => [column.key, column]));
      for (const cell of table.cells) {
        assert.ok(cell.count <= rows.get(cell.x)!.jobs, `${x} × ${by}: a cell never exceeds its row`);
        assert.ok(cell.count <= columns.get(cell.y)!.jobs, `${x} × ${by}: a cell never exceeds its column`);
      }
      assert.ok(table.rows.every(row => row.jobs <= table.total) && table.columns.every(column => column.jobs <= table.total), `${x} × ${by}`);
      // The largest cell's link, when the filter can express it, selects exactly its jobs.
      const [largest] = [...table.cells].sort((a, b) => b.count - a.count);
      const drill = largest && groupFilter(filter, x, largest.x, { dimension: by, key: largest.y });
      if (drill) assert.equal((await postingsMetric(db, drill)).data.total, largest.count, `${x} × ${by}: the cell's jobs`);
    }
  }
});
