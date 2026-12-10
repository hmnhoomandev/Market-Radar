import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { escoClient, type EscoRecord, type Fetcher } from '../lib/taxonomy/esco-client';
import { runEscoSync, skillKind } from '../lib/taxonomy/esco-sync';

// A synthetic ESCO: 3 skills and 1 skill group, 4 ISCO groups and 4 occupations. Occupation page 2 fails
// with the known server bug. Occupations 3 and 4 also fail when fetched by URI; the concept resource still
// returns occupation 3 (labels and code, no links), but not occupation 4.
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const skillUri = (n: number) => `http://data.europa.eu/esco/skill/${uuid(n)}`;
const occupationUri = (n: number) => `http://data.europa.eu/esco/occupation/${uuid(n)}`;
const iscoUri = (code: string) => `http://data.europa.eu/esco/isco/C${code}`;
const link = (uri: string) => ({ uri, href: `https://example.invalid?uri=${uri}` });

const skill = (n: number, en: string, de: string, reuse: string): EscoRecord => ({
  uri: skillUri(n), className: 'Skill', status: 'released',
  preferredLabel: { en, de, fr: `${en} (fr)`, it: `${en} (it)`, es: 'ignored' },
  alternativeLabel: { de: [`${de} alt`], nl: ['ignored'] },
  _links: {
    hasSkillType: [link('http://data.europa.eu/esco/skill-type/knowledge')],
    hasReuseLevel: [link(`http://data.europa.eu/esco/skill-reuse-level/${reuse}`)],
    isInScheme: [link('http://data.europa.eu/esco/concept-scheme/skills')],
  },
});
const isco = (code: string, en: string): EscoRecord => ({ uri: iscoUri(code), className: 'Occupation', code, preferredLabel: { en } });
const occupation = (n: number, en: string, de: string, essential: number[], optional: number[]): EscoRecord => ({
  uri: occupationUri(n), className: 'Occupation', code: `2512.${n}`, status: 'released',
  preferredLabel: { en, de }, alternativeLabel: { de: [`${de}/in`] }, description: { en: { literal: `${en} build software.` } },
  _links: {
    broaderIscoGroup: [link(iscoUri('2512'))],
    hasEssentialSkill: essential.map(id => link(skillUri(id))),
    hasOptionalSkill: optional.map(id => link(skillUri(id))),
  },
});

const skillPages: EscoRecord[][] = [
  [skill(1, 'SQL', 'SQL', 'cross-sector'), skill(2, 'work in teams', 'im Team arbeiten', 'transversal')],
  [skill(3, 'Python (computer programming)', 'Python', 'cross-sector'), { uri: 'http://data.europa.eu/esco/skill/S1.2', className: 'Skill' }],
];
const occupationPages: (EscoRecord[] | 'bug')[] = [
  [isco('2', 'Professionals'), isco('25', 'ICT professionals'), occupation(1, 'software developer', 'Softwareentwickler', [1, 3], [2])],
  'bug', // page 2 holds occupations 2 and 3 and the ISCO groups 251 and 2512
  [],
];
const allRecords: EscoRecord[] = [...skillPages.flat(), ...occupationPages.flatMap(page => page === 'bug' ? [] : page),
  occupation(2, 'web developer', 'Webentwickler', [3, 99], []), isco('251', 'Software developers and analysts'), isco('2512', 'Software developers')];

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fakeEsco: Fetcher = async url => {
  const parsed = new URL(url);
  const params = parsed.searchParams;
  const path = parsed.pathname.replace('/esco/api', '');
  if (path === '/search') {
    const uris = params.get('type') === 'skill' ? [1, 2, 3].map(skillUri) : [1, 2, 3, 4].map(occupationUri);
    return json(200, { total: uris.length, _embedded: { results: uris.map(uri => ({ uri })) } });
  }
  const bug = json(500, { message: "More than one value found for field 'hasSkillType'" });
  if (path === '/resource/concept') {
    if (params.get('uri') !== occupationUri(3)) return bug;
    return json(200, { uri: occupationUri(3), className: 'Concept', code: '2512.3', preferredLabel: { en: 'mobile developer', de: 'Mobile-Entwickler' },
      _links: { isInScheme: [link('http://data.europa.eu/esco/concept-scheme/occupations')] } });
  }
  const requested = params.getAll('uris');
  if (requested.length) {
    if (requested.includes(occupationUri(3)) || requested.includes(occupationUri(4))) return bug;
    return json(200, { _embedded: Object.fromEntries(allRecords.filter(record => requested.includes(record.uri)).map(record => [record.uri, record])) });
  }
  const pages = path.endsWith('/skill') ? skillPages : occupationPages;
  const page = pages[Number(params.get('offset'))];
  if (page === 'bug') return json(500, { logref: 'CognizoneException', message: "More than one value found for field 'hasSkillType' and language 'null'" });
  const total = path.endsWith('/skill') ? 4 : 7;
  return json(200, { total, _embedded: Object.fromEntries((page ?? []).map(record => [record.uri, record])) });
};

test('ESCO skills are classified as hard, soft or language', () => {
  assert.equal(skillKind('transversal', []), 'soft');
  assert.equal(skillKind('cross-sector', ['http://data.europa.eu/esco/concept-scheme/skills']), 'hard');
  assert.equal(skillKind('cross-sector', ['http://data.europa.eu/esco/concept-scheme/skill-language-groups']), 'language');
});

test('ESCO sync fills gaps from failing pages, falls back to the concept resource, records failures and can run again', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-esco-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  const db = await database();
  const client = () => escoClient({ fetch: fakeEsco, retries: 0, sleep: async () => undefined });

  const { report } = await runEscoSync(db, client(), { pageSize: 2 });
  assert.deepEqual(report.counts, { iscoGroups: 4, occupations: 3, skills: 3, occupationSkills: 4, aliases: report.counts.aliases });
  assert.deepEqual(report.expected, { occupations: 4, skills: 3 });
  assert.equal(report.skipped.skillGroups, 1);
  assert.equal(report.skipped.occupationSkillLinksToUnknownSkills, 1, 'occupation 2 links to an unknown skill');
  assert.deepEqual(report.kinds, { hard: 2, soft: 1 });
  assert.deepEqual(report.schemes, { skills: 3 });
  // Only occupation 4 is missing. The failing page and the failing batch were retried record by record, so
  // they are not failures of their own; occupation 3 came through the concept resource.
  assert.equal(report.failedPages, 1);
  assert.deepEqual(report.partial, [occupationUri(3)]);
  assert.equal(report.failures.length, 1);
  assert.match(report.failures[0].request, new RegExp(uuid(4)));
  assert.equal(report.failures[0].status, 500);
  assert.match(report.failures[0].message, /hasSkillType/);

  const occupations = await db.query<{ id: string; isco_code: string; labels: Record<string, string>; alt_labels: Record<string, string[]>; description_en: string }>(
    'SELECT id,isco_code,labels,alt_labels,description_en FROM radar_occupations ORDER BY id');
  assert.deepEqual(occupations.rows.map(row => [row.id, row.isco_code]),
    [[`esco:${uuid(1)}`, '2512'], [`esco:${uuid(2)}`, '2512'], [`esco:${uuid(3)}`, '2512']], 'occupation 3 takes its ISCO group from its code');
  assert.deepEqual(occupations.rows[0].labels, { de: 'Softwareentwickler', en: 'software developer' });
  assert.equal(occupations.rows[0].description_en, 'software developer build software.');
  const skills = await db.query<{ labels: Record<string, string>; alt_labels: Record<string, string[]>; skill_type: string; kind: string }>(
    `SELECT labels,alt_labels,skill_type,kind FROM radar_skills WHERE id=$1`, [`esco:${uuid(1)}`]);
  assert.deepEqual(skills.rows[0], { labels: { de: 'SQL', fr: 'SQL (fr)', it: 'SQL (it)', en: 'SQL' }, alt_labels: { de: ['SQL alt'] }, skill_type: 'knowledge', kind: 'hard' });
  const isco = await db.query<{ code: string; parent_code: string | null }>('SELECT code,parent_code FROM radar_isco_groups ORDER BY code');
  assert.deepEqual(isco.rows.map(row => [row.code, row.parent_code]), [['2', null], ['25', '2'], ['251', '25'], ['2512', '251']]);
  const alias = await db.query<{ concept_id: string }>(
    "SELECT concept_id FROM radar_aliases WHERE concept_type='occupation' AND alias_norm='softwareentwickler'");
  assert.deepEqual(alias.rows.map(row => row.concept_id), [`esco:${uuid(1)}`], '"Softwareentwickler/in" normalises to the same alias, stored once');
  const run = await db.query<{ status: string; warnings: unknown[] }>("SELECT status,warnings FROM radar_pipeline_runs WHERE kind='sync'");
  assert.equal(run.rows[0].status, 'ok');
  assert.equal(run.rows[0].warnings.length, 1);

  // A second sync keeps the same rows and rebuilds the aliases without duplicates.
  const again = await runEscoSync(db, client(), { pageSize: 2 });
  assert.deepEqual(again.report.counts, report.counts);
  const totals = await db.query<{ occupations: number; aliases: number; versions: number }>(
    `SELECT (SELECT count(*)::int FROM radar_occupations) AS occupations, (SELECT count(*)::int FROM radar_aliases) AS aliases,
            (SELECT count(*)::int FROM radar_taxonomy_versions) AS versions`);
  assert.deepEqual(totals.rows[0], { occupations: 3, aliases: report.counts.aliases, versions: 2 });
});
