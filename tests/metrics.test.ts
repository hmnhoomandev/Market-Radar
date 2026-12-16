// The ten metrics (plan step 8, docs/metrics.md) on a synthetic fixture whose answers are worked out by hand.
// Synthetic jobs only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database, type Connection } from '../lib/data/db';
import type { Query } from '../lib/query';
import {
  addMonths, cantonsMetric, demandMetric, employersMetric, entryBarrierMetric, hardSkillsMetric, languagesMetric, postingsMetric,
  rankRows, rolesMetric, softSkillsMetric, trendsMetric, zScore,
} from '../lib/metrics';
import { combinationKey, emptyFilter, filterQuery, readFilter } from '../lib/metrics/filter';
import { clearHref, monthHref, skillRowHref, toggleHref } from '../lib/metrics/explorer';
import { recomputeInferredSkills } from '../lib/sources/x28/project';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

test('month arithmetic, ranking and the z-test', () => {
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-06', -12), '2025-06');
  const rows = rankRows([
    { label: 'Other IT', count: 9, other: true }, { label: 'B', count: 2, other: false }, { label: 'A', count: 2, other: false },
    { label: 'C', count: 5, other: false }, { label: 'Zero', count: 0, other: false },
  ], row => row.other, 2);
  assert.deepEqual(rows.map(row => row.label), ['C', 'A', 'Other IT'], 'count, then label; the catch-all last without taking a slot; zeros left out');
  assert.equal(zScore(0, 40, 0, 40), null, 'no spread, no test');
  assert.equal(zScore(5, 40, 25, 40)!.toFixed(3), '4.619');
  assert.equal(combinationKey(['en', 'xx', 'de', 'it', 'de']), 'de+it+en+xx');
  assert.equal(combinationKey([]), 'none');
});

type Job = {
  id: string; company: string; family: string; created: string; occupation?: string; entry?: boolean | null; isIt?: boolean;
  exp?: number | null; edu?: string | null; agency?: boolean; flags?: string[]; duplicateOf?: string;
  cantons?: [string, number][]; skills?: [string, 'source' | 'ai', 'required' | 'preferred' | 'unknown'][];
  languages?: [string, 'source' | 'ai', string | null, 'required' | 'preferred' | 'unknown'][];
};

async function addJobs(db: Connection, jobs: Job[]) {
  for (const job of jobs) {
    await db.query(`INSERT INTO radar_jobs(id, source, external_id, title, created_at, first_seen, last_seen, company_id, occupation_id,
        role_family_id, is_it, is_entry_level, experience_min_years, education_level_id, via_agency, agency_reason, quality_flags, duplicate_of)
      VALUES ($1, 'x28', $2, $3, $4, '2026-12-01', '2026-12-01', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`, [
      job.id, job.id.slice(4), `Job ${job.id}`, job.created, job.company, job.occupation ?? null, job.family, job.isIt ?? true, job.entry ?? null,
      job.exp ?? null, job.edu ?? null, job.agency ?? false, job.agency ? 'source_flag' : null, job.flags ?? [], job.duplicateOf ?? null]);
    for (const [index, [canton, count]] of (job.cantons ?? []).entries()) {
      await db.query('INSERT INTO radar_job_locations(job_id, canton, n_locations, is_primary) VALUES ($1, $2, $3, $4)', [job.id, canton, count, index === 0]);
    }
    for (const [skill, origin, requirement] of job.skills ?? []) {
      await db.query('INSERT INTO radar_job_skills(job_id, skill_id, origin, requirement) VALUES ($1, $2, $3, $4)', [job.id, skill, origin, requirement]);
    }
    for (const [language, origin, level, requirement] of job.languages ?? []) {
      await db.query('INSERT INTO radar_job_languages(job_id, language, origin, min_level, requirement) VALUES ($1, $2, $3, $4, $5)',
        [job.id, language, origin, level, requirement]);
    }
  }
  await recomputeInferredSkills(db, jobs.map(job => job.id));
}

const eighteen: [string, number][] = ['AG', 'AI', 'AR', 'BL', 'BS', 'FR', 'GE', 'GL', 'GR', 'JU', 'LU', 'NE', 'NW', 'OW', 'SG', 'SH', 'SO', 'SZ'].map(code => [code, 1]);

// Universe: jobs 1 to 5. Job 6 is non-IT and job 7 a duplicate of job 1; neither counts anywhere.
const fixture: Job[] = [
  { id: 'x28:1', company: 'x28:c1', family: 'rf:software-developer', occupation: 'esco:occ-dev', created: '2026-11-10T09:00:00+01:00', entry: true,
    exp: 1, edu: 'efz', cantons: [['ZH', 52]],
    skills: [['tech:postgresql', 'source', 'unknown'], ['tech:postgresql', 'ai', 'preferred'], ['tech:mysql', 'ai', 'required']],
    languages: [['de', 'source', 'B2', 'unknown'], ['de', 'ai', 'C1', 'required'], ['en', 'ai', null, 'preferred']] },
  // 23:30 UTC on 31 October is 1 November in Zurich.
  { id: 'x28:2', company: 'x28:c1', family: 'rf:other-it', created: '2026-10-31T23:30:00Z', entry: false, exp: 2, edu: 'bachelor',
    cantons: eighteen, flags: ['multi_region'], skills: [['tech:sql', 'ai', 'required']], languages: [['en', 'ai', 'B2', 'preferred']] },
  { id: 'x28:3', company: 'x28:c2', family: 'rf:other-it', created: '2026-10-05T10:00:00+02:00', agency: true, flags: ['stale', 'no_location'],
    skills: [['tech:python', 'source', 'unknown'], ['soft:teamwork', 'source', 'unknown']], languages: [['en', 'source', 'B2', 'unknown']] },
  { id: 'x28:4', company: 'x28:c3', family: 'rf:web-frontend-developer', occupation: 'esco:occ-web', created: '2025-06-15T10:00:00+02:00', entry: true,
    exp: 5, edu: 'none', cantons: [['BE', 1]], flags: ['stale'],
    skills: [['tech:react', 'ai', 'required'], ['soft:teamwork', 'ai', 'unknown'], ['soft:communication', 'source', 'unknown']],
    languages: [['de', 'ai', 'B1', 'required'], ['fr', 'ai', 'B2', 'required']] },
  { id: 'x28:5', company: 'x28:c1', family: 'rf:other-it', created: '2026-12-01T08:00:00+01:00', exp: 0.5, edu: 'efz',
    cantons: [['ZH', 1], ['LI', 1]], languages: [['de', 'source', 'A2', 'unknown']] },
  { id: 'x28:6', company: 'x28:c3', family: 'rf:non-it', isIt: false, created: '2026-11-02T10:00:00+01:00', cantons: [['ZH', 1]],
    skills: [['tech:python', 'source', 'unknown']] },
  { id: 'x28:7', company: 'x28:c1', family: 'rf:software-developer', created: '2026-11-10T09:00:00+01:00', duplicateOf: 'x28:1', cantons: [['ZH', 1]] },
];

test('explorer links change one part of the filter and keep the rest', () => {
  const filter = { ...emptyFilter(), canton: ['ZH'], exp: ['4+' as const], langset: ['de+en'], entry: true, trendMonths: 6 as const, dropped: ['canton=XX'] };
  const params = (href: string) => [...new URLSearchParams(href.split('?')[1] ?? '').entries()];
  assert.deepEqual(params(toggleHref(filter, 'canton', 'BE')),
    [['canton', 'ZH'], ['canton', 'BE'], ['langset', 'de+en'], ['exp', '4+'], ['entry', '1'], ['trend', '6']], 'a + survives the round trip');
  assert.deepEqual(params(toggleHref(filter, 'canton', 'ZH')).filter(([key]) => key === 'canton'), [], 'a selected value is removed');
  assert.deepEqual(filter.canton, ['ZH'], 'the current filter is not changed');
  assert.ok(toggleHref(filter, 'canton', 'BE').startsWith('/?'));

  const skills = { ...emptyFilter(), skill: ['tech:cat-databases'] };
  assert.equal(skillRowHref(skills, 'tech:sql', 'tech:cat-databases'), '/?skill=tech%3Asql', 'a child replaces the node drilled into');
  assert.equal(skillRowHref(skills, 'tech:cat-databases', null), '/', 'a selected row is removed');
  assert.equal(skillRowHref({ ...emptyFilter(), skill: ['tech:java'] }, 'tech:cat-databases', null), '/?skill=tech%3Ajava&skill=tech%3Acat-databases',
    'at the top level rows add up');

  assert.equal(monthHref(emptyFilter(), '2026-11'), '/?from=2026-11&to=2026-11');
  assert.equal(monthHref({ ...emptyFilter(), from: '2026-11', to: '2026-11' }, '2026-11'), '/', 'clicking the selected month clears it');
  assert.equal(monthHref({ ...emptyFilter(), from: '2026-09', to: '2026-11' }, '2026-10'), '/?from=2026-10&to=2026-10');
  assert.equal(clearHref({ ...filter, employersWithAgencies: true }), '/?employers=all&trend=6', 'panel settings stay when filters are cleared');
});

test('the ten metrics on a fixture with known answers', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-metrics-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'db');
  const db = await database();
  const config = await readCatalogues();
  config.softSkills = config.softSkills.map(row => ({ ...row, esco_uri: '' }));
  config.tech = config.tech.map(row => ({ ...row, esco_uri: '' }));
  await loadCatalogues(db, config);
  await db.query("INSERT INTO radar_pipeline_runs(id, kind, source, status, as_of) VALUES ('run-1', 'ingest', 'x28', 'ok', '2026-12-01')");
  await db.query(`INSERT INTO radar_companies(id, source, source_company_id, name, is_agency, agency_reason) VALUES
    ('x28:c1', 'x28', 'c1', 'Alpha AG', false, null), ('x28:c2', 'x28', 'c2', 'Beta Personal AG', true, 'source_flag'),
    ('x28:c3', 'x28', 'c3', 'Gamma AG', false, null), ('x28:c9', 'x28', 'c9', 'Trend AG', false, null)`);
  await db.query(`INSERT INTO radar_occupations(id, uri, label_en) VALUES
    ('esco:occ-dev', 'urn:test:occ-dev', 'software developer'), ('esco:occ-web', 'urn:test:occ-web', 'web developer')`);
  await addJobs(db, fixture);
  const filter = (query: Query = {}) => readFilter(db, query);

  // The filter -------------------------------------------------------------------------------------------
  const parsed = await filter({
    canton: ['zh', 'XX', 'unknown'], role: ['rf:non-it', 'rf:other-it'], from: '2026-13', to: '2026-11', langset: ['en de', 'fr+xx', 'none'],
    exp: ['4 ', 'many'], entry: '1', skill: ['tech:python', 'soft:teamwork'], agencies: 'exclude', trend: '6',
  });
  assert.deepEqual([parsed.canton, parsed.role, parsed.from, parsed.to, parsed.langset, parsed.exp, parsed.skill, parsed.entry, parsed.excludeAgencies, parsed.trendMonths],
    [['ZH', 'unknown'], ['rf:other-it'], null, '2026-11', ['de+en', 'none'], ['4+'], ['tech:python'], true, true, 6]);
  assert.deepEqual(parsed.dropped, ['from=2026-13', 'canton=XX', 'role=rf:non-it', 'skill=soft:teamwork', 'langset=fr+xx', 'exp=many']);
  assert.deepEqual(await filter(filterQuery(parsed)), { ...parsed, dropped: [] }, 'the URL parameters read back to the same filter');
  assert.deepEqual([(await filter({ from: '2026-11', to: '2026-01' })).from, (await filter({ from: '2026-11', to: '2026-01' })).to], ['2026-01', '2026-11']);

  // M1 ---------------------------------------------------------------------------------------------------
  const m1 = await postingsMetric(db, await filter());
  assert.deepEqual(m1.data, { total: 5, entry: 2, notEntry: 1, unknown: 2, entryShare: 0.4, unknownShare: 0.4 });
  assert.equal(m1.base, 5);
  assert.deepEqual(m1.source, { source: 'x28', asOf: '2026-12-01', label: 'x28 test sample' });
  const entryOnly = await postingsMetric(db, await filter({ entry: '1' }));
  assert.equal(entryOnly.data.total, entryOnly.data.entry, 'with entry=1, total equals entry');
  assert.equal(entryOnly.data.entryShare, 0.4, 'the share keeps the wider base');
  assert.deepEqual((await postingsMetric(db, await filter({ company: 'x28:c2' }))).data,
    { total: 1, entry: 0, notEntry: 0, unknown: 1, entryShare: 0, unknownShare: 1 }, 'all unknown');
  assert.deepEqual((await postingsMetric(db, await filter({ canton: 'GE', company: 'x28:c3' }))).data,
    { total: 0, entry: 0, notEntry: 0, unknown: 0, entryShare: null, unknownShare: null }, 'an empty result');
  assert.deepEqual((await postingsMetric(db, await filter({ canton: 'BX' }))).notes, ['Unknown filter values ignored: canton=BX']);
  const total = async (query: Query) => (await postingsMetric(db, await filter(query))).data.total;
  assert.equal(await total({ canton: ['ZH', 'unknown'] }), 3, 'OR within a parameter');
  assert.equal(await total({ canton: 'ZH', role: 'rf:other-it' }), 1, 'AND across parameters');
  assert.equal(await total({ from: '2026-11', to: '2026-11' }), 2, 'months in Europe/Zurich');
  assert.equal(await total({ skill: 'tech:cat-databases' }), 2, 'a category matches inferred rows');
  assert.equal(await total({ skill: ['tech:postgresql', 'tech:python'] }), 2);
  assert.equal(await total({ skill: ['tech:postgresql', 'tech:python'], skill_match: 'all' }), 0);
  assert.equal(await total({ soft: 'soft:communication' }), 1);
  assert.equal(await total({ lang: 'en' }), 1, 'an English that is only preferred is not a stated language');
  assert.equal(await total({ langset: 'de' }), 2);
  assert.equal(await total({ exp: '4 ' }), 1);
  assert.equal(await total({ exp: '2-3', edu: 'vocational' }), 0);
  assert.equal(await total({ agencies: 'exclude' }), 4);
  assert.equal(await total({ english: '1' }), 1, 'asks for English and no other language');
  assert.equal(await total({ degree: 'none' }), 3, 'vocational training or no formal qualification');

  // M2 ---------------------------------------------------------------------------------------------------
  const m2 = await cantonsMetric(db, await filter({ canton: 'ZH' }));
  const canton = (code: string) => m2.data.cantons.find(row => row.code === code)!;
  assert.equal(m2.data.cantons.length, 27, 'every canton, with LI');
  assert.deepEqual([canton('ZH').count, canton('ZH').share, canton('BE').count, canton('GE').count, canton('TI').count, canton('LI').count], [2, 0.4, 1, 1, 0, 1],
    'the canton filter is ignored; 52 locations in ZH count once');
  assert.equal(m2.data.unknown, 1);
  assert.deepEqual(m2.notes, ['1 job lists more than 3 cantons.',
    'A job in several cantons counts in each.',
    'Liechtenstein is not on the map.']);

  // M3 ---------------------------------------------------------------------------------------------------
  const m3 = await rolesMetric(db, await filter({ role: ['rf:other-it', 'rf:software-developer'] }));
  assert.deepEqual(m3.data.rows.map(row => [row.id, row.count, row.share, row.entryShare]), [
    ['rf:software-developer', 1, 0.2, 1], ['rf:web-frontend-developer', 1, 0.2, 1], ['rf:other-it', 3, 0.6, 0],
  ], 'Other IT comes last');
  assert.equal((await rolesMetric(db, await filter({ role: 'rf:software-developer' }))).data.rows.length, 3, 'a selected family keeps the others in view');

  // M4 ---------------------------------------------------------------------------------------------------
  const categories = await hardSkillsMetric(db, await filter());
  assert.deepEqual([categories.data.level, categories.data.parent], ['category', null]);
  assert.deepEqual(categories.data.rows.map(row => [row.id, row.count, row.required]), [
    ['tech:cat-databases', 2, 2], ['tech:cat-programming', 2, 1], ['tech:cat-web', 1, 1],
  ], 'inferred rows carry the strongest requirement; React implies JavaScript, so job 4 counts under programming too');
  const databases = await hardSkillsMetric(db, await filter({ skill: 'tech:cat-databases' }));
  assert.deepEqual([databases.data.level, databases.data.parent, databases.base], ['skill', { id: 'tech:cat-databases', label: 'Databases', parentId: null }, 2],
    'the opened category is not a row of the list, so the shares are of its jobs');
  assert.deepEqual(databases.data.rows.map(row => [row.id, row.count]), [['tech:sql', 2]], 'PostgreSQL and MySQL count once under SQL');
  const tools = await hardSkillsMetric(db, await filter({ skill: 'tech:sql' }));
  assert.deepEqual([tools.data.level, tools.data.rows.map(row => [row.id, row.count, row.required])],
    ['tool', [['tech:mysql', 1, 1], ['tech:postgresql', 1, 0]]], 'a job naming only SQL counts at no tool; PostgreSQL from x28 and AI counts once');
  const siblings = await hardSkillsMetric(db, await filter({ skill: 'tech:postgresql' }));
  assert.deepEqual([siblings.data.level, siblings.data.parent?.id, siblings.data.rows.length], ['tool', 'tech:sql', 2], 'a selected tool shows its siblings');

  // M5 ---------------------------------------------------------------------------------------------------
  const m5 = await softSkillsMetric(db, await filter({ soft: 'soft:communication' }));
  assert.deepEqual(m5.data.rows.map(row => [row.id, row.count, row.share]), [['soft:teamwork', 2, 0.4], ['soft:communication', 1, 0.2]]);

  // M6 ---------------------------------------------------------------------------------------------------
  const french = await languagesMetric(db, await filter({ lang: 'fr' }));
  assert.deepEqual(french.data.combinations.map(row => [row.key, row.count]), [['de+fr', 1]], 'a filtered language is no row, so the list follows it');
  const chosen = await languagesMetric(db, await filter({ langset: 'en' }));
  assert.equal(chosen.data.combinations.length, 4, 'a chosen combination keeps the others in view');
  const m6 = await languagesMetric(db, await filter());
  assert.deepEqual(m6.data.combinations.map(row => [row.key, row.label, row.count, row.share]), [
    ['de', 'German', 2, 0.4], ['en', 'English', 1, 0.2], ['de+fr', 'German + French', 1, 0.2], ['none', 'no required language stated', 1, 0.2],
  ], 'x28 German GOOD with AI German C1 and English preferred gives de; only English preferred gives none');
  assert.deepEqual(m6.data.germanNotRequired, { count: 1, base: 4, share: 0.25 }, 'x28 English GOOD alone counts as German not required');
  assert.equal(m6.data.noneStated, 1);
  assert.deepEqual(m6.data.levels.de.rows.map(row => [row.level, row.count]), [['A1-A2', 1], ['B1', 1], ['C1-C2', 1], ['B2', 0], ['unknown', 0]], 'the largest first');
  assert.equal(m6.data.levels.de.approximate, true, 'the A2 of job 5 comes from x28');
  assert.ok(m6.data.levels.en.rows.some(row => row.count) && m6.data.levels.fr.rows.some(row => row.count));

  // M7 ---------------------------------------------------------------------------------------------------
  const m7 = await employersMetric(db, await filter({ company: 'x28:c3' }));
  assert.deepEqual(m7.data.rows.map(row => [row.id, row.count, row.share, row.isAgency]), [['x28:c1', 3, 0.6, false], ['x28:c3', 1, 0.2, false]]);
  assert.equal(m7.data.agencyShare, 0.2);
  assert.deepEqual(m7.notes, ['Direct employers only: 1 job posted through agencies is not listed.']);
  assert.deepEqual((await employersMetric(db, await filter({ employers: 'all' }))).data.rows.map(row => [row.label, row.isAgency]),
    [['Alpha AG', false], ['Beta Personal AG', true], ['Gamma AG', false]]);

  // M8 ---------------------------------------------------------------------------------------------------
  const m8 = await demandMetric(db, await filter({ from: '2026-12' }));
  assert.equal(m8.data.months.length, 13);
  assert.deepEqual(m8.data.months.filter(row => row.count).map(row => [row.month, row.count, row.partial]),
    [['2026-10', 1, false], ['2026-11', 2, false], ['2026-12', 1, true]], 'the period filter is ignored for the bars');
  assert.equal(m8.data.earlier, 1);
  assert.deepEqual(m8.data.change, { period: { from: '2026-12', to: '2026-12', count: 1 }, previous: { from: '2026-11', to: '2026-11', count: 2 }, delta: -1, pct: -0.5 });
  assert.deepEqual((await demandMetric(db, await filter())).data.change,
    { period: { from: '2026-11', to: '2026-11', count: 2 }, previous: { from: '2026-10', to: '2026-10', count: 1 }, delta: 1, pct: 1 }, 'the last complete month');
  const range = await demandMetric(db, await filter({ from: '2025-06', to: '2025-07' }));
  assert.deepEqual([range.data.months[0].month, range.data.months.length, range.data.earlier], ['2025-06', 19, 0], 'the range extends back to a selected start');
  assert.deepEqual(range.data.change?.previous, { from: '2025-04', to: '2025-05', count: 0 });
  assert.equal(range.data.change?.pct, null);

  // M9 ---------------------------------------------------------------------------------------------------
  const small = await trendsMetric(db, await filter());
  assert.deepEqual([small.data.status, small.data.periods], ['base-too-small', { p0: { from: '2026-06', to: '2026-08' }, p1: { from: '2026-09', to: '2026-11' }, n0: 0, n1: 3 }]);
  assert.match(small.notes[0], /^Not enough postings in Jun – Aug 2026/);

  // M10 --------------------------------------------------------------------------------------------------
  const m10 = await entryBarrierMetric(db, await filter());
  assert.deepEqual(m10.data.experience.map(row => [row.bucket, row.count]), [['0-1', 2], ['2-3', 1], ['4+', 1], ['unknown', 1]]);
  assert.deepEqual(m10.data.education.map(row => [row.bucket, row.count]), [['none', 1], ['vocational', 2], ['tertiary', 1], ['unknown', 1]]);
  assert.equal(m10.base, 5);
  const crossed = await entryBarrierMetric(db, await filter({ exp: '0-1', edu: 'tertiary' }));
  assert.deepEqual(crossed.data.experience.map(row => row.count), [0, 1, 0, 0], 'experience follows the education filter, not its own');
  assert.equal(crossed.data.education.reduce((sum, row) => sum + row.count, 0), 2, 'and education the experience filter');

  // M9 with enough jobs: 40 per period at a company of their own --------------------------------------------
  const trendJobs: Job[] = [];
  for (const [period, created] of [[0, '2026-07-15T10:00:00+02:00'], [1, '2026-10-15T10:00:00+02:00']] as const) {
    for (let index = 0; index < 40; index++) {
      const engineers = period === 0 ? 20 : 5;
      const skills: Job['skills'] = [];
      if (index < (period === 0 ? 5 : 25)) skills.push(['tech:python', 'source', 'unknown']);
      if (index >= 25 && index < (period === 0 ? 35 : 37)) skills.push(['tech:sql', 'source', 'unknown']);
      if (index >= 37 && period === 1 || index >= 38 && period === 0) skills.push(['tech:java', 'source', 'unknown']);
      trendJobs.push({ id: `x28:t${period}-${index}`, company: 'x28:c9', created, family: index < engineers ? 'rf:data-engineer' : 'rf:other-it', skills });
    }
  }
  await addJobs(db, trendJobs);
  const trends = await trendsMetric(db, await filter({ company: 'x28:c9', from: '2026-10' }));
  assert.deepEqual([trends.data.status, trends.data.periods.n0, trends.data.periods.n1, trends.base], ['ok', 40, 40, 80]);
  const brief = (rows: { id: string; k0: number; k1: number; change: number }[]) => rows.map(row => [row.id, row.k0, row.k1, row.change]);
  assert.deepEqual(brief(trends.data.roles.rising), [['rf:other-it', 20, 35, 0.375]]);
  assert.deepEqual(brief(trends.data.roles.falling), [['rf:data-engineer', 20, 5, -0.375]]);
  assert.deepEqual(brief(trends.data.skills.rising), [['tech:python', 5, 25, 0.5]], 'SQL (10 to 12) is not significant; Java (2 to 3) has too few jobs');
  assert.deepEqual(trends.data.skills.falling, []);
  assert.equal((await trendsMetric(db, await filter({ company: 'x28:c9', trend: '6' }))).data.status, 'base-too-small');
});
