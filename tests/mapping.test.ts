// x28 tag mapping (plan step 5): candidate search, the OpenRouter client, checks of AI answers, the soft-skill
// catalogue and a whole mapping run with a fake AI. Synthetic tags and concepts only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { chooseCandidates, expandTags, inBatches, type ChoiceItem } from '../lib/ai/map-tags';
import { emptyUsage, openRouterClient, OpenRouterError, type ChatRequest, type OpenRouterClient } from '../lib/ai/openrouter';
import { ingestX28 } from '../lib/pipeline/load';
import { runX28Mapping } from '../lib/pipeline/mapping';
import { tagCoverage } from '../lib/pipeline/status';
import { CandidateIndex, stem } from '../lib/taxonomy/candidates';
import { checkCatalogues, loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';
import { parseCsv, writeCsv } from '../lib/taxonomy/csv';
import { normalize } from '../lib/taxonomy/normalize';

test('candidate search finds compounds, shared words and wrapped names', () => {
  const labels: Record<string, string[]> = {
    'esco:dev': ['software developer', 'Softwareentwickler'],
    'esco:sysadmin': ['ICT system administrator', 'Systemadministrator'],
    'soft:problem-solving': ['Problem solving', 'Problemlösungskompetenz'],
    'tech:csharp': ['C#'],
    ...Object.fromEntries(['hvac', 'water', 'marine', 'sensor', 'chemical'].map(field => [`esco:${field}`, [`${field} engineer`]])),
  };
  const concepts = new Map(Object.entries(labels).map(([id, [label]]) => [id, { id, label, detail: '' }]));
  const index = new CandidateIndex(concepts, Object.entries(labels).flatMap(([concept_id, spellings]) =>
    spellings.map(spelling => ({ alias_norm: normalize(spelling), concept_id }))));
  const ids = (term: string) => index.search(term).map(candidate => candidate.id);

  assert.equal(ids('Software-Entwickler')[0], 'esco:dev', 'character trigrams join German compounds');
  assert.equal(ids('solve problems')[0], 'soft:problem-solving', 'stemmed words match in any order');
  assert.ok(ids('C# programmieren').includes('tech:csharp'), 'a known name inside a longer term');
  const engineer = ids('ICT systems engineer');
  assert.ok(engineer.indexOf('esco:sysadmin') >= 0 && engineer.indexOf('esco:sysadmin') < engineer.indexOf('esco:hvac'), 'rare words outweigh "engineer"');
  assert.deepEqual(['entwicklung', 'entwickler', 'solving', 'solve', 'ict'].map(stem), ['entwickl', 'entwickl', 'solv', 'solv', 'ict']);
  assert.equal(index.concept('esco:dev')?.label, 'software developer');
});

test('the OpenRouter client sends no identifying headers, retries and counts usage', async () => {
  const requests: RequestInit[] = [];
  const answers = [
    new Response('{"error":{"message":"rate limited"}}', { status: 429 }),
    Response.json({ model: 'test/model', choices: [{ message: { content: '```json\n{"ok":true}\n```' } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 } }),
  ];
  const sleeps: number[] = [];
  const client = openRouterClient({
    apiKey: 'test-key-not-real', model: 'test/model', sleep: async ms => { sleeps.push(ms); },
    fetch: async (url, init) => {
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      requests.push(init!);
      return answers.shift()!;
    },
  });
  const request: ChatRequest = { messages: [{ role: 'user', content: 'hello' }], schema: { name: 'answer', schema: { type: 'object' } } };
  const result = await client.chat(request);
  assert.deepEqual(result.json, { ok: true });
  assert.deepEqual(sleeps, [1000]);
  assert.deepEqual(client.usage, { calls: 1, input_tokens: 10, output_tokens: 5, cost_usd: 0.001 });
  assert.deepEqual(Object.keys(requests[1].headers as Record<string, string>).sort(), ['Authorization', 'Content-Type']);
  const body = JSON.parse(String(requests[1].body));
  assert.deepEqual(body.provider, { data_collection: 'deny', require_parameters: true });
  assert.equal(body.response_format.json_schema.strict, true);
  assert.ok(!('temperature' in body), 'current Claude endpoints refuse a temperature together with require_parameters');

  const failing = openRouterClient({ apiKey: 'test-key-not-real', sleep: async () => undefined, fetch: async () => new Response('bad request', { status: 400 }) });
  await assert.rejects(failing.chat(request), (error: unknown) => error instanceof OpenRouterError && error.status === 400 && !error.retryable);
  assert.throws(() => openRouterClient({ apiKey: '' }), /OPENROUTER_API_KEY/);
});

test('an answer cut off at the length limit is asked for again with more room', async () => {
  const limits: number[] = [];
  const cut = { model: 't/m', choices: [{ finish_reason: 'length', message: { content: '{"ok":tr' } }], usage: { prompt_tokens: 10, completion_tokens: 4000, cost: 0.002 } };
  const whole = { model: 't/m', choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 6000, cost: 0.003 } };
  const answers = [cut, whole];
  const client = openRouterClient({ apiKey: 'test-key-not-real', sleep: async () => undefined, fetch: async (_url, init) => {
    limits.push(JSON.parse(String(init!.body)).max_tokens);
    return Response.json(answers.shift()!);
  } });
  const result = await client.chat({ messages: [{ role: 'user', content: 'long' }], schema: { name: 'answer', schema: { type: 'object' } }, maxTokens: 4000 });
  assert.deepEqual(result.json, { ok: true });
  assert.deepEqual(limits, [4000, 8000]);
  assert.equal(client.usage.calls, 2, 'both requests are counted');
});

/** A client that answers from a function instead of OpenRouter and counts its calls. */
function fakeClient(answer: (request: ChatRequest, items: Record<string, unknown>[]) => unknown): OpenRouterClient & { sent: Record<string, unknown>[][] } {
  const usage = emptyUsage();
  const sent: Record<string, unknown>[][] = [];
  return {
    model: 'fake/model', usage, sent,
    async chat(request: ChatRequest) {
      const items = JSON.parse(request.messages.at(-1)!.content) as Record<string, unknown>[];
      sent.push(items);
      usage.calls++;
      usage.cost_usd += 0.01;
      return { json: answer(request, items), model: 'fake/model', usage: { calls: 1, input_tokens: 0, output_tokens: 0, cost_usd: 0.01 } };
    },
  };
}

test('AI answers are checked: one per tag, a choice among the candidates, confidence clamped', async () => {
  const candidates = [{ id: 'tech:java', label: 'Java', detail: 'our technology catalogue' }, { id: 'esco:other', label: 'other', detail: '' }];
  const items: ChoiceItem[] = ['1', '2', '3', '4'].map(id => ({ key: `SKILL:${id}`, type: 'SKILL', label: `tag ${id}`, examples: ['phrase'], candidates }));
  const client = fakeClient(() => ({ results: [
    { key: 'SKILL:1', choice: 1, confidence: 1.4 },
    { key: 'SKILL:2', choice: null, confidence: 0.7 },
    { key: 'SKILL:3', choice: 5, confidence: 0.9 },
    { key: 'SKILL:1', choice: 2, confidence: 0.5 },
    { key: 'SKILL:9', choice: 1, confidence: 0.5 },
  ] }));
  const { choices, errors } = await chooseCandidates(client, items);
  assert.deepEqual([...choices], [['SKILL:1', { concept_id: 'tech:java', confidence: 1 }], ['SKILL:2', { concept_id: null, confidence: 0.7 }]]);
  assert.deepEqual(errors.sort(), ['SKILL:1: answered twice', 'SKILL:3: choice 5 is not one of 2 candidates', 'SKILL:4: no answer', 'unknown key SKILL:9']);
  assert.deepEqual(Object.keys(client.sent[0][0]), ['key', 'type', 'label', 'examples', 'candidates'], 'only labels, phrases and candidates are sent');
  assert.deepEqual(Object.keys((client.sent[0][0].candidates as object[])[0]), ['n', 'label', 'detail']);

  const expander = fakeClient(() => ({ results: [{ key: 'SKILL:1', terms: ['a', ' b ', '', 'c', 'd'] }, { key: 'SKILL:7', terms: ['x'] }] }));
  assert.deepEqual([...await expandTags(expander, items.slice(0, 2))], [['SKILL:1', ['a', 'b', 'c']]]);

  const outcomes = await inBatches([1, 2, 3, 4, 5], 2, 2, async batch => {
    if (batch.includes(3)) throw new Error('timeout');
    return batch.length;
  });
  assert.deepEqual(outcomes, [{ ok: true, value: 2 }, { ok: false, error: 'timeout', batch: [3, 4] }, { ok: true, value: 1 }]);
});

test('soft-skill catalogue checks; CSV rows round-trip', async () => {
  const config = await readCatalogues();
  assert.ok(config.softSkills.length >= 30);
  const teamwork = config.softSkills.find(row => row.id === 'teamwork')!;
  const { errors, warnings } = checkCatalogues({
    ...config,
    softSkills: [...config.softSkills,
      { ...teamwork, id: 'Team Work', label_de: '', aliases: '', esco_uri: '' },
      { ...teamwork, id: 'teamwork-2', aliases: 'PostgreSQL', esco_uri: teamwork.esco_uri }],
  });
  assert.ok(errors.includes('soft-skills.csv: invalid id "Team Work"'));
  assert.ok(errors.includes('soft-skills.csv Team Work: label_en and label_de are required'));
  assert.ok(errors.some(error => /esco_uri: ".*" appears twice/.test(error)));
  assert.ok(warnings.some(warning => /"postgresql" names tech:postgresql and soft:teamwork-2|"postgresql" names postgresql and soft:teamwork-2/.test(warning)));

  const rows = [{ a: 'plain', b: 'with, comma', c: 'say "hi"' }, { a: '#not a comment', b: '', c: null }];
  assert.deepEqual(parseCsv(writeCsv(['a', 'b', 'c'], rows)), [{ a: 'plain', b: 'with, comma', c: 'say "hi"' }, { a: '#not a comment', b: '', c: '' }]);
});

const posting = (id: string, title: string, tags: [type: string, tagId: string, name: string][]) => ({
  id, title, deleted: false, url: `https://example.test/${id}`, created: '2026-11-20T09:00:00.000+01:00', updated: '2026-11-30T10:00:00.000+01:00',
  language: 'de', company: { id: 900 + Number(id.slice(-1)), name: `Beispiel ${id} AG`, recruitmentagency: false },
  plaincontent: 'Synthetische Stelle.', geolocations: [{ country: 'CH', province: 'ZH' }], sample: 'general',
  metadata: tags.map(([type, tagId, name]) => ({ type, id: tagId, name, source: 'CONTENT', phrase: name })),
});

test('a mapping run: reviewed rows, lexical matches, AI choices, projection, issues and coverage', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-mapping-'));
  const configDirectory = join(directory, 'config');
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = join(directory, 'db');
  const db = await database();

  // Synthetic ESCO: two transversal skills (one our soft catalogue covers) and four occupations with families.
  const transversal = (n: number) => `http://data.europa.eu/esco/skill/00000000-0000-4000-8000-00000000010${n}`;
  await db.query(`INSERT INTO radar_skills(id, uri, origin, label_en, kind, reuse_level) VALUES
    ('esco:t1', $1, 'esco', 'work in teams', 'soft', 'transversal'), ('esco:t2', $2, 'esco', 'use databases', 'soft', 'transversal')`,
  [transversal(1), transversal(2)]);
  const config = await readCatalogues();
  config.softSkills = config.softSkills.map(row => ({ ...row, esco_uri: row.id === 'teamwork' ? transversal(1) : '' }));
  config.tech = config.tech.map(row => ({ ...row, esco_uri: '' }));
  const catalogues = await loadCatalogues(db, config);
  assert.equal(catalogues.counts.escoTransversalSoft, 1);
  assert.deepEqual((await db.query("SELECT id, kind, canonical_id, parent_id FROM radar_skills WHERE id IN ('esco:t1', 'esco:t2') ORDER BY id")).rows, [
    { id: 'esco:t1', kind: 'soft', canonical_id: 'soft:teamwork', parent_id: null },
    { id: 'esco:t2', kind: 'hard', canonical_id: null, parent_id: 'tech:cat-other-professional' },
  ], 'a transversal skill is soft only when our soft catalogue covers it');

  await db.query(`INSERT INTO radar_occupations(id, uri, label_en) VALUES
    ('esco:occ-dev', 'urn:test:dev', 'software developer'), ('esco:occ-sys', 'urn:test:sys', 'ICT system administrator'),
    ('esco:occ-nurse', 'urn:test:nurse', 'nurse'), ('esco:occ-car', 'urn:test:car', 'car mechanic')`);
  await db.query(`INSERT INTO radar_role_family_members(family_id, occupation_id) VALUES
    ('rf:software-developer', 'esco:occ-dev'), ('rf:system-network-engineer', 'esco:occ-sys'), ('rf:non-it', 'esco:occ-nurse'), ('rf:non-it', 'esco:occ-car')`);
  await db.query(`INSERT INTO radar_aliases(concept_type, concept_id, alias, alias_norm, lang, origin, reviewed) VALUES
    ('occupation', 'esco:occ-dev', 'Softwareentwickler', 'softwareentwickler', 'de', 'esco', true),
    ('occupation', 'esco:occ-sys', 'ICT system administrator', 'ict system administrator', 'en', 'esco', true),
    ('occupation', 'esco:occ-nurse', 'nurse', 'nurse', 'en', 'esco', true),
    ('occupation', 'esco:occ-car', 'car mechanic', 'car mechanic', 'en', 'esco', true)`);

  const onCall: [string, string, string] = ['SKILL', '25215267', 'Pikettdienst leisten'];
  await ingestX28(db, [
    posting('2001', 'Junior Software Engineer', [['JOB', '11001045', 'Software-Entwickler'], ['SKILL', '25219344', 'Java programmieren'], ['SKILL', '213', 'Teamfähigkeit'], onCall]),
    // A context word of the title is a JOB tag too; the IT occupation decides.
    posting('2002', 'ICT System Engineer Healthcare', [['JOB', '11000550', 'Pflegefachmann'], ['JOB', '11000811', 'Systemingenieur'], onCall]),
    posting('2003', 'Fachperson Fahrzeugtechnik', [['JOB', '11001725', 'Automechaniker'], ['SKILL', '167', 'Selbstverwirklichung'], onCall]),
  ], { input: 'synthetic.json' });

  await mkdir(configDirectory);
  await copyFile(resolve('config/entry-level.csv'), join(configDirectory, 'entry-level.csv'));
  const tagMap = (extra = '') => writeFile(join(configDirectory, 'x28-tag-map.csv'), [
    '# synthetic review', 'tag_type,tag_id,tag_label,concept_id,method,note',
    'JOB,11000550,Pflegefachmann,esco:occ-nurse,manual,', 'JOB,11001725,Automechaniker,esco:occ-car,,', 'SKILL,167,Selbstverwirklichung,,,no counterpart', extra,
  ].join('\n'));

  // A reviewed row that names an unknown concept stops the run before anything changes.
  await tagMap('JOB,11000811,Systemingenieur,esco:nobody,manual,');
  await assert.rejects(runX28Mapping(db, { ai: null, configDirectory }), /unknown occupation esco:nobody/);
  assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM radar_source_tag_map WHERE tag_type = $1', ['JOB'])).rows[0].n, 0);

  // The AI maps "Systemingenieur" and "Java programmieren" and finds nothing for the on-call duty.
  // The fake sees what OpenRouter would see: labels, no ids.
  const wanted: Record<string, string> = { Systemingenieur: 'ICT system administrator', 'Java programmieren': 'Java' };
  const ai = fakeClient((request, items) => ({
    results: items.map(item => {
      if (request.schema.name === 'search_terms') return { key: item.key, terms: item.label === 'Systemingenieur' ? ['ICT system administrator'] : [] };
      const target = wanted[item.label as string];
      const index = (item.candidates as { label: string }[]).findIndex(candidate => candidate.label === target || candidate.label.startsWith(`${target} (`));
      return { key: item.key, choice: target && index >= 0 ? index + 1 : null, confidence: 0.8 };
    }),
  }));
  await tagMap();
  const first = await runX28Mapping(db, { ai, configDirectory });
  const report = first.report;
  assert.equal(report.reviewed_rows, 3);
  assert.equal(report.lexical.compact, 1, '"Software-Entwickler" = "Softwareentwickler"');
  assert.ok(report.lexical.exact >= 1, '"Teamfähigkeit" is the German label of soft:teamwork');
  assert.equal(report.ai.mapped, 2);
  assert.equal(report.ai.usage.calls, ai.usage.calls);
  assert.ok(report.ai.usage.cost_usd > 0);

  const maps = new Map((await db.query<{ key: string; concept_id: string | null; method: string; reviewed: boolean }>(
    "SELECT tag_type || ':' || tag_id AS key, concept_id, method, reviewed FROM radar_source_tag_map WHERE source = 'x28' AND tag_type <> 'INDUSTRY'")).rows
    .map(row => [row.key, row]));
  assert.deepEqual({ ...maps.get('JOB:11001045') }, { key: 'JOB:11001045', concept_id: 'esco:occ-dev', method: 'alias', reviewed: false });
  assert.deepEqual({ ...maps.get('JOB:11000811') }, { key: 'JOB:11000811', concept_id: 'esco:occ-sys', method: 'ai', reviewed: false });
  assert.deepEqual({ ...maps.get('SKILL:213') }, { key: 'SKILL:213', concept_id: 'soft:teamwork', method: 'exact', reviewed: true });
  assert.deepEqual({ ...maps.get('SKILL:167') }, { key: 'SKILL:167', concept_id: null, method: 'manual', reviewed: true });

  const jobs = (await db.query("SELECT id, is_it, role_family_id, occupation_id FROM radar_jobs ORDER BY id")).rows;
  assert.deepEqual(jobs, [
    { id: 'x28:2001', is_it: true, role_family_id: 'rf:software-developer', occupation_id: 'esco:occ-dev' },
    { id: 'x28:2002', is_it: true, role_family_id: 'rf:system-network-engineer', occupation_id: 'esco:occ-sys' },
    { id: 'x28:2003', is_it: false, role_family_id: 'rf:non-it', occupation_id: 'esco:occ-car' },
  ]);
  const skills = (await db.query("SELECT skill_id FROM radar_job_skills WHERE job_id = 'x28:2001' AND origin = 'source' ORDER BY skill_id")).rows;
  assert.deepEqual(skills, [{ skill_id: 'soft:teamwork' }, { skill_id: 'tech:java' }]);
  const issue = `x28:${onCall[0]}:${onCall[1]}`;
  assert.deepEqual((await db.query("SELECT field FROM radar_issues WHERE kind = 'unmapped_tag' AND status = 'open'")).rows, [{ field: issue }],
    'a tag in three jobs without a concept');

  const coverage = await tagCoverage(db);
  const job = coverage.types.find(type => type.tag_type === 'JOB')!;
  assert.deepEqual([job.distinct, job.mapped, job.reviewed, job.mapped_occurrences, job.occurrences], [4, 4, 2, 4, 4]);
  const skill = coverage.types.find(type => type.tag_type === 'SKILL')!;
  assert.equal(skill.top_unmapped[0].label, 'Pikettdienst leisten');
  assert.equal(coverage.jobs_with_occupation, 3);

  // Reviewing the on-call tag closes its issue; tags with a row are not asked again.
  await tagMap(`${onCall.join(',')},,manual,no concept fits`);
  const callsBefore = ai.usage.calls;
  const second = await runX28Mapping(db, { ai, configDirectory });
  assert.equal(ai.usage.calls, callsBefore);
  assert.equal(second.report.unmapped_issues, 0);
  assert.deepEqual((await db.query("SELECT status FROM radar_issues WHERE kind = 'unmapped_tag'")).rows, [{ status: 'resolved' }]);

  // --refresh asks again for automatic rows only.
  const third = await runX28Mapping(db, { ai, configDirectory, refresh: true });
  assert.equal(third.report.ai.asked, 2);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_pipeline_runs WHERE kind = 'map' AND status = 'ok'")).rows[0].n, 3);
});
