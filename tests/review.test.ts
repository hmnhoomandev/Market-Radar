// Spot check and evaluation (plan step 7): the sample, the posting view, verdicts from the reviewer's answers and
// accuracy for x28, the applied AI and other models. Synthetic postings only (plan D12).

import { uncheckedSource } from '../lib/pipeline/quality';
import { checkScore, pickPostings, saveCheck, searchPostings } from '../lib/pipeline/spot-check';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { emptyUsage, type ChatRequest, type OpenRouterClient } from '../lib/ai/openrouter';
import { runEnrichment } from '../lib/pipeline/enrich';
import { evaluateSpotChecks } from '../lib/pipeline/evaluate';
import { ingestX28 } from '../lib/pipeline/load';
import { applyResolution, readFamilies } from '../lib/pipeline/resolve';
import { highlight, readReviewForm, reviewPosting, reviewSample, reviewVersion, saveReview } from '../lib/pipeline/review';
import { readEntryTerms } from '../lib/pipeline/rules/entry-level';
import { loadCatalogues, readCatalogues } from '../lib/taxonomy/catalogues';

test('quotes and x28 phrases are highlighted word by word', () => {
  const segments = highlight('Du kennst C++ und  Java-Script. Teamfähigkeit!', [
    { quote: 'kennst C++', source: 'ai' }, { quote: 'java script', source: 'source' }, { quote: 'C++ und', source: 'source' }, { quote: null, source: 'ai' },
  ]);
  assert.deepEqual(segments.map(segment => [segment.text, segment.ai, segment.source]), [
    ['Du ', false, false], ['kennst ', true, false], ['C++', true, true], [' und', false, true], ['  ', false, false],
    ['Java-Script', false, true], ['. Teamfähigkeit!', false, false],
  ]);
  const words = highlight('Erfahrung mit JavaScript und R.', [{ quote: 'R', source: 'ai' }, { quote: 'Java', source: 'source' }]);
  assert.deepEqual(words.filter(segment => segment.ai || segment.source).map(segment => segment.text), ['R'], 'whole words only');
});

const posting = (id: string, title: string, company: number, text: string, language = 'de') => ({
  id, title, deleted: false, url: `https://example.test/${id}`, created: '2026-11-20T09:00:00.000+01:00', updated: '2026-11-30T10:00:00.000+01:00',
  language, company: { id: company, name: `Beispiel ${company} AG`, recruitmentagency: false },
  plaincontent: text, geolocations: [{ country: 'CH', province: 'ZH' }], sample: 'general', metadata: [],
});

function fakeModel(model: string, answers: Record<string, unknown>): OpenRouterClient {
  return {
    model, usage: emptyUsage(),
    async chat(request: ChatRequest) {
      const title = /^Title: (.*)$/m.exec(request.messages[1].content)![1];
      return { json: answers[title], model, usage: { calls: 1, input_tokens: 10, output_tokens: 5, cost_usd: 0.001 } };
    },
  };
}

const answer = (change: Record<string, unknown>) => ({
  is_it: { value: true, quote: 'Developer' }, role_family: { id: 'rf:software-developer', quote: 'Developer' },
  seniority: { value: 'unknown', quote: null }, experience_min_years: { value: null, quote: null }, education_level: { id: null, quote: null },
  remote: { value: null, quote: null }, text_language: 'de', tools: [], languages: [], soft_skills: [], ...change,
});

test('a spot check: sample, posting, verdicts and accuracy for x28 and each model', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-review-'));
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
  assert.deepEqual(await reviewSample(db, 'tester'), { model: null, entries: [] }, 'nothing to check before AI answers are applied');

  await ingestX28(db, [
    posting('4001', 'Junior Python Developer', 801, 'Du programmierst mit Python und Java. SQL ist von Vorteil. Sehr gute Deutschkenntnisse. Teamfähigkeit.'),
    posting('4002', 'Support Engineer', 802, 'Support Engineer for our helpdesk. Hybrid work possible. At least 3 years of experience.', 'en'),
    posting('4003', 'Lagerist', 803, 'Lagerist für unser Lager.'),
  ], { input: 'synthetic.json' });
  const applied = fakeModel('fake/a', {
    'Junior Python Developer': answer({
      seniority: { value: 'junior', quote: 'Junior Python Developer' },
      tools: [{ name: 'Python', requirement: 'required', quote: 'Du programmierst mit Python' }, { name: 'Java', requirement: 'required', quote: 'Python und Java' }],
      languages: [{ code: 'de', min_level: 'C1', requirement: 'required', quote: 'Sehr gute Deutschkenntnisse' }],
      soft_skills: [{ id: 'soft:teamwork', quote: 'Teamfähigkeit' }],
    }),
    'Support Engineer': answer({
      is_it: { value: true, quote: 'Support Engineer' }, role_family: { id: 'rf:it-support', quote: 'Support Engineer' }, text_language: 'en',
      remote: { value: 'hybrid', quote: 'Hybrid work possible' }, experience_min_years: { value: 3, quote: 'At least 3 years of experience' },
    }),
    Lagerist: { not: 'an answer' },
  });
  await runEnrichment(db, { ai: applied });
  const other = fakeModel('fake/b', {
    'Junior Python Developer': answer({ is_it: { value: false, quote: 'Junior Python Developer' }, role_family: { id: 'rf:non-it', quote: 'Junior Python Developer' },
      tools: [{ name: 'Python', requirement: 'required', quote: 'Python' }, { name: 'SQL', requirement: 'preferred', quote: 'SQL ist von Vorteil' }, { name: 'Rust', requirement: 'required', quote: 'Rust ist Pflicht' }] }),
    'Support Engineer': answer({ is_it: { value: true, quote: 'Support Engineer' }, role_family: { id: 'rf:it-support', quote: 'Support Engineer' } }),
    Lagerist: { not: 'an answer' },
  });
  await runEnrichment(db, { ai: other, apply: false });

  // x28 calls the developer job non-IT and names Java and SQL: the IT status becomes a conflict.
  await db.query("UPDATE radar_job_fields SET source_value = 'false' WHERE job_id = 'x28:4001' AND field = 'is_it'");
  // A skill of kind language (as ESCO has them) belongs to the languages list, not to the skills.
  await db.query("INSERT INTO radar_skills(id, uri, origin, label_en, kind) VALUES ('esco:german', 'urn:test:german', 'esco', 'German', 'language')");
  await db.query(`INSERT INTO radar_job_skills(job_id, skill_id, origin, evidence) VALUES
    ('x28:4001', 'tech:java', 'source', 'Java'), ('x28:4001', 'tech:sql', 'source', 'SQL'), ('x28:4001', 'esco:german', 'source', 'Deutsch')`);
  await applyResolution(db, ['x28:4001'], { families: await readFamilies(db), entry: await readEntryTerms() });

  const sample = await reviewSample(db, 'tester');
  assert.equal(sample.model, 'fake/a');
  assert.deepEqual(sample.entries.map(entry => [entry.job_id, entry.stratum, entry.reviewed]), [
    ['x28:4001', 'IT status: source and AI disagree', false], ['x28:4002', 'Not in German', false],
  ], 'the posting without a usable answer is left out');

  const view = (await reviewPosting(db, 'x28:4001'))!;
  assert.deepEqual([view.fields.is_it.source, view.fields.is_it.ai, view.fields.entry_level.ai], [false, true, true]);
  assert.deepEqual(view.lists.skills.map(item => [item.id, Boolean(item.ai), Boolean(item.source)]),
    [['tech:java', true, true], ['tech:python', true, false], ['tech:sql', false, true]]);
  assert.deepEqual(view.lists.languages.map(item => [item.id, item.ai?.min_level]), [['de', 'C1']]);
  assert.equal(view.previous, null);

  const form = (entries: Record<string, string | string[]>) => new Map(Object.entries(entries).map(([name, value]) => [name, Array.isArray(value) ? value : [value]]));
  const answers = { job: 'x28:4001', is_it: 'true', role_family: 'rf:software-developer', entry_level: 'true', experience_min_years: '-', education_level: 'null', remote: 'null' };
  await assert.rejects(readReviewForm(db, form({ ...answers, role_family: 'rf:astronaut' })), /Not a valid value for role_family/);
  await assert.rejects(readReviewForm(db, form({ ...answers, experience_min_years: '40' })), /Not a valid value for experience_min_years/);
  await assert.rejects(readReviewForm(db, form({ ...answers, remote: '' })), /Not a valid value for remote: every value field needs an answer/);
  const input = await readReviewForm(db, form({ ...answers, wrong: ['skills:tech:sql'], version: reviewVersion(view) }));
  await assert.rejects(saveReview(db, 'x28:4001', 'tester', { ...input, version: 'stale' }), /The posting changed since you opened it/);
  assert.deepEqual(input.values, { is_it: true, role_family: 'rf:software-developer', entry_level: true, experience_min_years: null, education_level: null, remote: null });
  assert.equal(await saveReview(db, 'x28:4001', 'tester', input), 18);
  const verdicts = (await db.query<{ field: string; item: string; subject: string; verdict: string }>(
    "SELECT field, item, subject, verdict FROM radar_spot_checks WHERE job_id = 'x28:4001' ORDER BY field, item, subject")).rows.map(row => `${row.field} ${row.item} ${row.subject} ${row.verdict}`);
  assert.deepEqual(verdicts, [
    'education_level null ai right', 'entry_level true ai right', 'entry_level true source missed', 'experience_min_years null ai right',
    'is_it true ai right', 'is_it true source wrong', 'languages de ai right', 'languages de source missed', 'remote null ai right',
    'role_family "rf:software-developer" ai right', 'role_family "rf:software-developer" source missed',
    'skills tech:java ai right', 'skills tech:java source right', 'skills tech:python ai right', 'skills tech:python source missed', 'skills tech:sql source wrong',
    'soft_skills soft:teamwork ai right', 'soft_skills soft:teamwork source missed',
  ]);
  const again = (await reviewPosting(db, 'x28:4001', 'tester'))!;
  assert.deepEqual(again.previous, { values: input.values, wrong: ['skills:tech:sql'] });
  assert.equal(reviewVersion(again), input.version, 'the version ignores earlier verdicts');
  // Saving again replaces the reviewer's verdicts.
  assert.equal(await saveReview(db, 'x28:4001', 'tester', input), 18);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM radar_spot_checks WHERE job_id = 'x28:4001'")).rows[0].n, 18);
  assert.deepEqual((await reviewSample(db, 'tester')).entries.map(entry => entry.reviewed), [true, false]);

  // Checks on the Quality tab: chosen at random they make the score, and a correction counts on the market pages.
  assert.deepEqual(await pickPostings(db, 'random', null), ['x28:4002'], 'only what nobody has checked');
  assert.equal(await uncheckedSource(db), null, 'x28 has a checked posting');
  assert.deepEqual((await searchPostings(db, 'support', null)).map(row => [row.id, row.checked]), [['x28:4002', false]]);
  assert.deepEqual(await checkScore(db), { postings: 0, right: 0, values: 0, weakest: null }, 'the first spot check is not in the score');
  const blind = await readReviewForm(db, form({ job: 'x28:4002', is_it: 'true', role_family: 'rf:it-support', entry_level: 'false', experience_min_years: '-', education_level: 'null', remote: 'remote' }));
  assert.equal(await saveCheck(db, 'x28:4002', 'tester', blind, 'random'), 2);
  const job = async () => (await db.query<{ experience_min_years: number | null; remote: string | null }>("SELECT experience_min_years, remote FROM radar_jobs WHERE id = 'x28:4002'")).rows[0];
  assert.deepEqual(await job(), { experience_min_years: null, remote: 'remote' }, 'the person wins, also with "not stated"');
  await applyResolution(db, ['x28:4002'], { families: await readFamilies(db), entry: await readEntryTerms() });
  assert.deepEqual(await job(), { experience_min_years: null, remote: 'remote' }, 'and keeps winning when resolved again');
  const score = await checkScore(db);
  assert.deepEqual([score.postings, score.right, score.values], [1, 3, 6]);
  assert.ok(score.weakest && ['experience_min_years', 'remote', 'entry_level'].includes(score.weakest.field));
  await saveCheck(db, 'x28:4002', 'tester', blind, 'search');
  assert.equal((await checkScore(db)).postings, 1, 'a posting checked again stays in its sample');
  assert.deepEqual(await pickPostings(db, 'random', null), []);

  // A second reviewer of the same posting does not count twice: the first one's verdicts are used.
  await saveReview(db, 'x28:4001', 'another', { ...input, values: { ...input.values, is_it: false } });
  assert.equal((await evaluateSpotChecks(db, 'random')).reviewed_jobs, 1, 'the random check is reported on its own');
  const evaluation = await evaluateSpotChecks(db, 'stratified');
  assert.equal(evaluation.reviewed_jobs, 1);
  assert.deepEqual(evaluation.reviewers.sort(), ['another', 'tester']);
  const value = (field: string) => evaluation.values.find(row => row.field === field)!;
  assert.deepEqual([value('is_it').ai.accuracy, value('is_it').source?.accuracy, value('remote').source], [1, 0, null]);
  const skills = evaluation.lists.find(row => row.field === 'skills')!;
  assert.deepEqual([skills.ai.precision, skills.ai.recall, skills.source.precision, skills.source.recall], [1, 1, 0.5, 0.5]);
  const scored = Object.fromEntries(evaluation.models.map(model => [model.model, model]));
  assert.deepEqual(Object.keys(scored), ['fake/a', 'fake/b']);
  assert.equal(scored['fake/a'].values.is_it.accuracy, 1);
  assert.equal(scored['fake/b'].values.is_it.accuracy, 0);
  assert.deepEqual({ ...scored['fake/a'].lists.skills }, { right: 2, wrong: 0, missed: 0, unjudged: 0, precision: 1, recall: 1 }, 'the applied model scores as reviewed');
  assert.deepEqual({ ...scored['fake/b'].lists.skills }, { right: 1, wrong: 1, missed: 1, unjudged: 0, precision: 0.5, recall: 0.5 },
    'Python right, SQL wrong, Java missed; the made-up Rust was dropped by the quote check');
});
