// AI enrichment (plan step 6): code checks of an answer, and whole runs with a fake model: cache by text,
// one retry with the problems listed, failures as issues, AI values in the resolution, model comparison.
// Synthetic postings only (plan D12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { enrichSchema, systemPrompt } from '../lib/ai/enrich-job';
import { emptyUsage, keyStatus, OpenRouterError, type ChatRequest, type OpenRouterClient } from '../lib/ai/openrouter';
import { quoteMatcher, verifyEnrichment, type Reference } from '../lib/ai/verify';
import { ASSUMED_COST_PER_TEXT, compareModels, enrichmentSetup, estimateEnrichment, runEnrichment } from '../lib/pipeline/enrich';
import { ingestX28 } from '../lib/pipeline/load';
import { enrichmentStatus } from '../lib/pipeline/status';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

const reference: Reference = {
  families: new Map([['rf:software-developer', { is_it: true }], ['rf:non-it', { is_it: false }]]),
  softSkills: new Set(['soft:teamwork']),
  education: new Set(['efz', 'bachelor']),
  languages: new Set(['de', 'en', 'fr']),
};

/** An answer with every section; `change` replaces some of them. */
const answer = (change: Record<string, unknown> = {}) => ({
  is_it: { value: true, quote: 'Junior Python Developer' },
  role_family: { id: 'rf:software-developer', quote: 'Junior Python Developer' },
  seniority: { value: 'unknown', quote: null },
  experience_min_years: { value: null, quote: null },
  education_level: { id: null, quote: null },
  remote: { value: null, quote: null },
  text_language: 'de',
  tools: [], languages: [], soft_skills: [],
  ...change,
});

test('quotes must occur in the posting; failing fields and items are dropped and reported', () => {
  const found = quoteMatcher('Junior Python Developer', 'Du arbeitest mit Python und Django.\nSehr gute  Deutschkenntnisse sind Pflicht.');
  assert.ok(found('sehr gute deutschkenntnisse'), 'case and spacing do not matter');
  assert.ok(found('Du arbeitest mit Python ... Deutschkenntnisse'), 'parts around an ellipsis are found separately');
  assert.ok(!found('Du arbeitest mit Java'));
  assert.ok(!found('Du … x'), 'each part needs at least two characters');
  assert.ok(!found(null));
  const words = quoteMatcher('Frontend Developer', 'Erfahrung mit JavaScript und NoSQL. •Kenntnisse in Java.');
  assert.ok(!words('Java Script') && !words('SQL'), 'only whole words: no "SQL" inside "NoSQL"');
  assert.ok(words('JavaScript') && words('Kenntnisse in Java'), 'a symbol stuck to a word is a boundary');
  assert.ok(!quoteMatcher('Developer', 'Erfahrung mit JavaScript.')('Java'));

  const posting = { title: 'Junior Python Developer', text: 'Du arbeitest mit Python. Teamfähigkeit. Abgeschlossene Lehre. 3 Jahre Erfahrung.' };
  assert.deepEqual(verifyEnrichment([], posting, reference), { enrichment: null, errors: ['the answer is not a JSON object'] });
  assert.deepEqual(verifyEnrichment({ is_it: null }, posting, reference).errors, ['the answer lacks role_family, seniority, experience_min_years, education_level, remote, text_language, tools, languages, soft_skills']);

  const { enrichment, errors } = verifyEnrichment(answer({
    seniority: { value: 'mid', quote: '3 Jahre Erfahrung' },
    experience_min_years: { value: 40, quote: '3 Jahre Erfahrung' },
    education_level: { id: 'efz', quote: 'Abgeschlossene Lehre' },
    remote: { value: 'sometimes', quote: 'Teamfähigkeit' },
    text_language: 'xx',
    tools: [{ name: 'Python', requirement: 'required', quote: 'Du arbeitest mit Python' }, { name: 'Java', requirement: 'must', quote: 'Du arbeitest mit Java' },
      { name: 'Go', requirement: 'often', quote: 'Du arbeitest mit Python' }],
    languages: [{ code: 'DE', min_level: 'C3', requirement: 'required', quote: 'Teamfähigkeit' }, { code: 'xx', min_level: null, requirement: 'required', quote: 'Teamfähigkeit' }],
    soft_skills: [{ id: 'soft:teamwork', quote: 'Teamfähigkeit' }, { id: 'soft:magic', quote: 'Teamfähigkeit' }],
  }), posting, reference);
  assert.deepEqual(enrichment, {
    is_it: { value: true, quote: 'Junior Python Developer' },
    role_family: { value: 'rf:software-developer', quote: 'Junior Python Developer' },
    seniority: { value: 'mid', quote: '3 Jahre Erfahrung' },
    entry_level: { value: false, quote: '3 Jahre Erfahrung' },
    experience_min_years: null,
    education_level: { value: 'efz', quote: 'Abgeschlossene Lehre' },
    remote: null,
    text_language: null,
    tools: [{ name: 'Python', requirement: 'required', quote: 'Du arbeitest mit Python' }, { name: 'Go', requirement: 'unknown', quote: 'Du arbeitest mit Python' }],
    languages: [{ code: 'de', min_level: null, requirement: 'required', quote: 'Teamfähigkeit' }],
    soft_skills: [{ id: 'soft:teamwork', quote: 'Teamfähigkeit' }],
  });
  assert.deepEqual(errors, [
    'experience_min_years: 40 is out of range', 'remote: unknown value sometimes', 'text_language: unknown code xx',
    'tool Java: quote not found in the posting: "Du arbeitest mit Java"', 'language: unknown code "xx"', 'soft skill: unknown id "soft:magic"',
  ]);

  const contradiction = verifyEnrichment(answer({ role_family: { id: 'rf:non-it', quote: 'Junior Python Developer' } }), posting, reference);
  assert.equal(contradiction.enrichment!.is_it, null);
  assert.equal(contradiction.enrichment!.role_family, null);
  assert.deepEqual(contradiction.errors, ['is_it (true) and role_family (rf:non-it) contradict each other']);
});

test('the enrichment schema is strict and nullable enums use anyOf', async () => {
  const config = await readCatalogues();
  const context = {
    families: config.roleFamilies.map(row => ({ id: `rf:${row.id}`, label: row.label_en, description: row.description })),
    softSkills: config.softSkills.map(row => ({ id: `soft:${row.id}`, label: row.label_en, label_de: row.label_de })),
    education: config.education.map(row => ({ id: row.id, label: row.label_en })),
  };
  const { schema } = enrichSchema(context);
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    const object = node as Record<string, unknown>;
    if (object.type === 'object') {
      assert.equal(object.additionalProperties, false);
      assert.deepEqual(Object.keys(object.properties as object).sort(), [...(object.required as string[])].sort(), 'strict mode needs every property required');
    }
    if (Array.isArray(object.type)) assert.ok(!('enum' in object), 'Anthropic refuses an enum under a type list');
    Object.values(object).forEach(walk);
  };
  walk(schema);
  const prompt = systemPrompt(context);
  assert.ok(prompt.includes('rf:software-developer') && prompt.includes('soft:teamwork'));
});

/** A model that answers by posting title; `attempt` is 2 when the request carries the problems of a first answer. */
function fakeModel(model: string, answerFor: (title: string, attempt: number) => unknown): OpenRouterClient & { calls: { title: string; attempt: number }[] } {
  const usage = emptyUsage();
  const calls: { title: string; attempt: number }[] = [];
  return {
    model, usage, calls,
    async chat(request: ChatRequest) {
      const title = /^Title: (.*)$/m.exec(request.messages[1].content)![1];
      const attempt = request.messages.length > 2 ? 2 : 1;
      calls.push({ title, attempt });
      usage.calls++;
      usage.cost_usd += 0.002;
      const json = answerFor(title, attempt);
      if (json instanceof Error) throw json;
      return { json, model, usage: { calls: 1, input_tokens: 100, output_tokens: 50, cost_usd: 0.002 } };
    },
  };
}

const posting = (id: string, title: string, company: number, text: string) => ({
  id, title, deleted: false, url: `https://example.test/${id}`, created: '2026-11-20T09:00:00.000+01:00', updated: '2026-11-30T10:00:00.000+01:00',
  language: 'de', company: { id: company, name: `Beispiel ${company} AG`, recruitmentagency: false },
  plaincontent: text, geolocations: [{ country: 'CH', province: 'ZH' }], sample: 'general', metadata: [],
});

test('an enrichment run: cache by text, retry, failures as issues, AI values resolved, models compared', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-enrich-'));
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
  const { reference: loaded } = await enrichmentSetup(db);
  assert.ok(loaded.families.get('rf:non-it')?.is_it === false && loaded.softSkills.has('soft:teamwork') && loaded.languages.has('de'));

  const developer = 'Wir suchen einen Junior Python Developer. Du arbeitest mit Python 3 und Django 4. Kenntnisse in FooBarTool sind von Vorteil. '
    + 'Sehr gute Deutschkenntnisse und gute Englischkenntnisse. Teamfähigkeit ist wichtig. Home Office möglich. Erste Erfahrung mit SQL.';
  await ingestX28(db, [
    posting('3001', 'Junior Python Developer', 901, developer),
    posting('3002', 'Python Developer (Junior)', 902, developer),
    posting('3003', 'Fachperson Betreuung HF', 903, 'Fachperson Betreuung HF für unsere Station. Abgeschlossene Ausbildung HF.'),
    posting('3004', 'Systemtechniker', 904, 'Systemtechniker für unseren Support.'),
  ], { input: 'synthetic.json' });

  const developerAnswer = answer({
    seniority: { value: 'junior', quote: 'Junior Python Developer' },
    experience_min_years: { value: 1, quote: 'Erste Erfahrung mit SQL' },
    remote: { value: 'hybrid', quote: 'Home Office möglich' },
    tools: [
      { name: 'Python', requirement: 'preferred', quote: 'Du arbeitest mit Python 3 und Django 4' },
      { name: 'Python 3', requirement: 'required', quote: 'Du arbeitest mit Python 3' },
      { name: 'Django 4', requirement: 'required', quote: 'Django 4' },
      { name: 'FooBarTool', requirement: 'preferred', quote: 'Kenntnisse in FooBarTool sind von Vorteil' },
      { name: 'Deutsch', requirement: 'required', quote: 'Sehr gute Deutschkenntnisse' },
      { name: 'Teamfähigkeit', requirement: 'required', quote: 'Teamfähigkeit ist wichtig' },
    ],
    languages: [
      { code: 'de', min_level: 'B2', requirement: 'required', quote: 'Sehr gute Deutschkenntnisse' },
      { code: 'de', min_level: 'C1', requirement: 'required', quote: 'Sehr gute Deutschkenntnisse' },
      { code: 'en', min_level: 'B2', requirement: 'preferred', quote: 'gute Englischkenntnisse' },
    ],
    soft_skills: [{ id: 'soft:teamwork', quote: 'Teamfähigkeit ist wichtig' }],
  });
  const nurseAnswer = answer({
    is_it: { value: true, quote: 'Fachperson Betreuung HF' },
    role_family: { id: 'rf:non-it', quote: 'Fachperson Betreuung HF' },
    education_level: { id: 'hf', quote: 'Abgeschlossene Ausbildung HF' },
  });
  const supportAnswer = answer({
    is_it: { value: true, quote: 'Systemtechniker' }, role_family: { id: 'rf:other-it', quote: 'Systemtechniker für unseren Support' },
  });
  let supportDown = true;
  const ai = fakeModel('fake/model', (title, attempt) => {
    if (title === 'Junior Python Developer') {
      return attempt === 1 ? { ...developerAnswer, tools: [...developerAnswer.tools, { name: 'Kotlin', requirement: 'required', quote: 'Du arbeitest mit Kotlin' }] } : developerAnswer;
    }
    if (title === 'Fachperson Betreuung HF') return nurseAnswer;
    if (title === 'Systemtechniker') return supportDown ? new OpenRouterError('HTTP 400: bad request', 400, false) : supportAnswer;
    throw new Error(`unexpected title ${title}`);
  });

  await assert.rejects(runEnrichment(db, { ai, limit: -1 }), /limit must be a whole number/);
  await assert.rejects(runEnrichment(db, { ai, concurrency: 0 }), /concurrency must be a whole number/);
  await assert.rejects(runEnrichment(db, { ai, limit: 0 }), /No stored answers of fake\/model .*nothing to apply/, 'applying a model without answers would wipe the AI values');
  const first = await runEnrichment(db, { ai, concurrency: 2 });
  assert.equal(first.report.texts, 3, 'the two developer postings share one text');
  assert.deepEqual(ai.calls.map(call => `${call.title} ${call.attempt}`).sort(),
    ['Fachperson Betreuung HF 1', 'Fachperson Betreuung HF 2', 'Junior Python Developer 1', 'Junior Python Developer 2', 'Systemtechniker 1']);
  assert.deepEqual([first.report.asked, first.report.retried, first.report.clean, first.report.with_errors, first.report.failed], [3, 2, 1, 1, 1]);
  assert.equal(first.report.usage.total.cost_usd, 0.01);
  const stored = (await db.query<{ job_id: string; valid: boolean; errors: string[]; cost_usd: string }>(
    'SELECT job_id, valid, errors, cost_usd FROM radar_enrichments ORDER BY job_id')).rows;
  assert.deepEqual(stored.map(row => [row.job_id, row.valid, Number(row.cost_usd)]), [['x28:3001', true, 0.004], ['x28:3003', true, 0.004], ['x28:3004', false, 0]]);
  assert.match(stored[2].errors[0], /^request failed: HTTP 400/);

  // AI values: both developer postings get them; the contradiction leaves the nurse without is_it and family.
  const fields = async (jobId: string) => Object.fromEntries((await db.query<{ field: string; ai_value: unknown; resolved_value: unknown; resolved_origin: string }>(
    'SELECT field, ai_value, resolved_value, resolved_origin FROM radar_job_fields WHERE job_id = $1', [jobId])).rows
    .map(row => [row.field, [row.ai_value, row.resolved_value, row.resolved_origin]]));
  const second = await fields('x28:3002');
  assert.deepEqual(second.entry_level, [true, true, 'ai']);
  assert.deepEqual(second.seniority, ['junior', 'junior', 'ai']);
  assert.deepEqual(second.remote, ['hybrid', 'hybrid', 'ai']);
  assert.deepEqual(second.experience_min_years, [1, 1, 'ai']);
  assert.deepEqual(second.role_family, ['rf:software-developer', 'rf:software-developer', 'ai']);
  const nurse = await fields('x28:3003');
  assert.equal(nurse.is_it[0], null);
  assert.deepEqual(nurse.education_level, ['hf', 'hf', 'ai']);

  const skills = (await db.query("SELECT skill_id, requirement FROM radar_job_skills WHERE job_id = 'x28:3002' AND origin = 'ai' ORDER BY skill_id")).rows;
  assert.deepEqual(skills, [
    { skill_id: 'soft:teamwork', requirement: 'unknown' },
    { skill_id: 'tech:django', requirement: 'required' },
    { skill_id: 'tech:python', requirement: 'required' },
  ], '"Python" and "Python 3" are one skill with the stronger requirement; versions are dropped; a spoken language is no tool');
  assert.ok((await db.query("SELECT 1 FROM radar_job_skills WHERE job_id = 'x28:3002' AND origin = 'inferred'")).rows.length > 0, 'implied skills follow');
  assert.deepEqual((await db.query("SELECT language, min_level, requirement FROM radar_job_languages WHERE job_id = 'x28:3001' AND origin = 'ai' ORDER BY language")).rows, [
    { language: 'de', min_level: 'C1', requirement: 'required' }, { language: 'en', min_level: 'B2', requirement: 'preferred' },
  ]);
  assert.deepEqual((await db.query("SELECT term, count FROM radar_unknown_terms WHERE concept_type = 'skill' ORDER BY term")).rows,
    [{ term: 'Deutsch', count: 1 }, { term: 'FooBarTool', count: 1 }], 'counted per text, not per job');
  const invalid = async () => (await db.query<{ job_id: string; status: string }>(
    "SELECT job_id, status FROM radar_issues WHERE kind = 'invalid_ai' ORDER BY job_id")).rows.map(row => `${row.job_id} ${row.status}`);
  assert.deepEqual(await invalid(), ['x28:3003 open', 'x28:3004 open']);

  // A second run asks only about the text without a usable answer.
  supportDown = false;
  const callsBefore = ai.calls.length;
  const again = await runEnrichment(db, { ai });
  assert.deepEqual(ai.calls.slice(callsBefore).map(call => call.title), ['Systemtechniker']);
  assert.equal(again.report.answered_before, 2);
  assert.deepEqual(await invalid(), ['x28:3003 open', 'x28:3004 resolved']);
  assert.deepEqual((await fields('x28:3004')).role_family, ['rf:other-it', 'rf:other-it', 'ai']);

  // Another model is stored for comparison without touching the applied values.
  const other = fakeModel('fake/other', title => title === 'Junior Python Developer'
    ? { ...developerAnswer, remote: { value: null, quote: null }, tools: developerAnswer.tools.slice(0, 1) }
    : title === 'Fachperson Betreuung HF' ? answer({ is_it: { value: false, quote: 'Fachperson Betreuung HF' }, role_family: { id: 'rf:non-it', quote: 'Fachperson Betreuung HF' } }) : supportAnswer);
  const compared = await runEnrichment(db, { ai: other, apply: false });
  assert.equal(compared.report.applied, null);
  assert.deepEqual((await fields('x28:3001')).remote, ['hybrid', 'hybrid', 'ai']);
  const { models, pairs } = await compareModels(db);
  assert.deepEqual(models.map(row => [row.model, row.texts, row.clean, row.with_errors, row.failed, row.requests]),
    [['fake/model', 3, 2, 1, 0, 4], ['fake/other', 3, 3, 0, 0, 3]]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].texts, 3);
  assert.equal(pairs[0].fields.remote, 2 / 3);
  assert.equal(pairs[0].fields.is_it, 2 / 3, 'the first model has no is_it for the nurse');

  // The estimate counts only what is not answered yet, and prices a text from what this model's answers cost so far.
  const known = await estimateEnrichment(db, 'fake/model');
  assert.deepEqual([known.texts, known.answered, known.to_read, known.basis, known.estimated_usd], [3, 3, 0, 'history', 0]);
  assert.ok(known.per_text_usd > 0);
  const forced = await estimateEnrichment(db, 'fake/model', { force: true, limit: 2 });
  assert.equal(forced.to_read, 2);
  assert.equal(forced.estimated_usd, Math.round(2 * known.per_text_usd * 1e4) / 1e4);
  const fresh = await estimateEnrichment(db, 'fake/never-asked');
  assert.deepEqual([fresh.answered, fresh.to_read, fresh.basis, fresh.per_text_usd, fresh.estimated_usd], [0, 3, 'assumed', ASSUMED_COST_PER_TEXT, 0.0045]);

  // --force asks again and keeps one valid answer per text.
  await runEnrichment(db, { ai, force: true, limit: 1 });
  assert.deepEqual((await db.query("SELECT text_hash FROM radar_enrichments WHERE model = 'fake/model' AND valid GROUP BY text_hash HAVING count(*) > 1")).rows, []);
  await assert.rejects(runEnrichment(db, { ai, configDirectory: join(directory, 'missing') }), /ENOENT|missing/);

  // A spent key stops the run: nothing is stored for the refused text, and the run is marked failed.
  const broke = fakeModel('fake/broke', title => title === 'Fachperson Betreuung HF'
    ? new OpenRouterError('HTTP 403: Key limit exceeded (total limit)', 403, false) : developerAnswer);
  await assert.rejects(runEnrichment(db, { ai: broke, concurrency: 1 }), /Enrichment stopped after 1 of 3 texts .*Key limit exceeded.*run again to continue/);
  assert.deepEqual(broke.calls.map(call => call.title), ['Junior Python Developer', 'Fachperson Betreuung HF'], 'no request after the refusal');
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_enrichments WHERE model = 'fake/broke'")).rows[0].n, 1);
  assert.deepEqual((await db.query("SELECT status FROM radar_pipeline_runs WHERE kind = 'enrich' ORDER BY started_at DESC LIMIT 1")).rows, [{ status: 'failed' }]);
  // Ten failures in a row stop it too.
  const down = fakeModel('fake/down', () => new OpenRouterError('HTTP 400: provider error', 400, false));
  const many = Array.from({ length: 12 }, (_, index) => posting(String(3100 + index), `Stelle ${index}`, 950 + index, `Synthetische Stelle Nummer ${index}.`));
  await ingestX28(db, many, { input: 'synthetic-2.json' });
  await assert.rejects(runEnrichment(db, { ai: down, concurrency: 1, apply: false }), /10 requests in a row failed/);
  assert.equal(down.calls.length, 10);
  await db.query("DELETE FROM radar_jobs WHERE id LIKE 'x28:31%'");

  // A failing database write stops every worker; the run is marked failed.
  const writes = fakeModel('fake/writes', () => supportAnswer);
  await db.query(`CREATE FUNCTION fail_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'disk full'; END $$`);
  await db.query("CREATE TRIGGER fail_insert BEFORE INSERT ON radar_enrichments FOR EACH ROW WHEN (NEW.model = 'fake/writes') EXECUTE FUNCTION fail_insert()");
  await assert.rejects(runEnrichment(db, { ai: writes, concurrency: 1, apply: false }), /disk full/);
  assert.deepEqual([...new Set(writes.calls.map(call => call.title))], ['Junior Python Developer'], 'no text is asked after the failed write');
  await db.query('DROP TRIGGER fail_insert ON radar_enrichments');

  const status = await enrichmentStatus(db);
  assert.equal(status.applied?.model, 'fake/model');
  assert.equal(status.texts, 3);
  assert.equal(status.issues.invalid_ai, 1);
  assert.ok(status.fields.some(field => field.field === 'remote' && field.ai_only === 2));
});

test('the key limit is read as numbers, and a refusal or a missing key is an error', async () => {
  const answers = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
  assert.deepEqual(await keyStatus({ apiKey: 'test-key-not-real', fetch: answers({ data: { limit: 10, limit_remaining: 7.5, usage: 2.5 } }) }), { limit: 10, remaining: 7.5, used: 2.5 });
  assert.deepEqual(await keyStatus({ apiKey: 'test-key-not-real', fetch: answers({ data: { limit: null, limit_remaining: null, usage: 1 } }) }), { limit: null, remaining: null, used: 1 });
  await assert.rejects(keyStatus({ apiKey: 'test-key-not-real', fetch: answers({}, 401) }), /HTTP 401/);
  await assert.rejects(keyStatus({ apiKey: '' }), /OPENROUTER_API_KEY/);
});
