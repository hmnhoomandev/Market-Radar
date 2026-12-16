// AI Radar (docs/insights-plan.md I14–I20) with a scripted model on a generated demo database: the tools, the
// filter checks, the figures and their links, the limits, and that no posting text or title reaches the model.
// Generated postings only.

import { phaseAfter, usualSeconds } from '../lib/radar/phases';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyUsage, openRouterClient, type ConverseRequest, type ConverseResult, type ToolClient } from '../lib/ai/openrouter';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import { jobList } from '../lib/metrics/jobs';
import { searchQuery } from '../lib/query';
import { askRadar, pageContext } from '../lib/radar/engine';
import { admitQuestion, parseRadarRequest, QuestionLimiter, safePage } from '../lib/radar/guard';
import { findValues, fold, toolFilter, toolQuery } from '../lib/radar/tools';
import { RADAR_LIMITS, type RadarEvent } from '../lib/radar/types';
import { buildDemo } from '../lib/sources/demo';

type Step = (request: ConverseRequest) => Partial<ConverseResult>;

/** A model that plays the given steps in order and records every request. */
function scriptedModel(steps: Step[]): ToolClient & { requests: ConverseRequest[] } {
  const requests: ConverseRequest[] = [];
  return {
    model: 'fake/radar', usage: emptyUsage(), requests,
    async converse(request) {
      const { onText, ...sent } = request;
      requests.push(structuredClone(sent));
      const step = steps[Math.min(requests.length - 1, steps.length - 1)];
      const reply = { text: '', toolCalls: [], model: 'fake/radar', usage: { ...emptyUsage(), calls: 1, input_tokens: 100, output_tokens: 10 }, ...step(request) };
      // The text streams in two pieces, as a model's would.
      if (onText && reply.text) { const half = Math.ceil(reply.text.length / 2); onText(reply.text.slice(0, half)); onText(reply.text.slice(half)); }
      return reply;
    },
  };
}
const call = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });
const toolResults = (request: ConverseRequest) => request.messages.flatMap(message => (message.role === 'tool' ? [JSON.parse(message.content)] : []));

test('the tool filter and the page filter read like a page', () => {
  assert.deepEqual(toolQuery({ canton: ['ZH', ' '], role: 'rf:data', beginners: true, no_degree: false, direct_employers_only: true, from: '2026-09', skill_match: 'all' }), {
    canton: ['ZH'], role: ['rf:data'], entry: '1', agencies: 'exclude', from: '2026-09', skill_match: 'all',
  });
  assert.deepEqual(toolQuery(null), {});
  assert.deepEqual(toolFilter({ ...emptyFilter(), canton: ['ZH'], englishOnly: true, to: '2026-11' }), { canton: ['ZH'], english_only: true, to: '2026-11' });
  assert.equal(fold('Zürich, Genève'), 'zurich geneve');
  assert.equal(fold('C# / .NET'), 'c# .net');
});

test('a request is checked before anything is spent', () => {
  assert.equal(parseRadarRequest(null), 'The request is not valid.');
  assert.equal(parseRadarRequest({ question: '  ' }), 'Ask a question.');
  assert.match(String(parseRadarRequest({ question: 'x'.repeat(RADAR_LIMITS.question + 1) })), /at most 600/);
  assert.equal(parseRadarRequest({ question: 'Hi', history: [{ role: 'system', text: 'x' }] }), 'The request is not valid.');
  const parsed = parseRadarRequest({
    question: ' Which canton? ', page: '//evil.example/x',
    history: [{ role: 'assistant', text: 'Hello' }, { role: 'user', text: 'A' }, { role: 'user', text: 'B' }, { role: 'assistant', text: 'C' }, { role: 'user', text: 'failed' }],
  });
  assert.deepEqual(parsed, {
    question: 'Which canton?', page: '/', voice: false, speaker: null, mode: 'chat',
    history: [{ role: 'user', text: 'A\n\nB' }, { role: 'assistant', text: 'C' }],
  }, 'starts with a question, joins two in a row, drops an unanswered question and a foreign page');
  // The page AI Radar came from (?from=) is only ever a path on this site.
  assert.equal(safePage('/builder?canton=ZH'), '/builder?canton=ZH');
  for (const page of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 42]) assert.equal(safePage(page), '/');
  // The mode is one of the three; anything else is Chat.
  const mode = (value: unknown) => (parseRadarRequest({ question: 'Hi', mode: value }) as { mode: string }).mode;
  assert.deepEqual(['tour', 'grains', 'chat', 'TOUR', 'present', undefined].map(mode), ['tour', 'grains', 'chat', 'chat', 'chat', 'chat']);
});

test('questions are limited per visitor and per day', () => {
  const limiter = new QuestionLimiter();
  const limits = { hourly: 2, daily: 3 };
  const t0 = Date.UTC(2026, 11, 10, 8);
  assert.equal(limiter.take('a', limits, t0), 'ok');
  assert.equal(limiter.take('a', limits, t0 + 1), 'ok');
  assert.equal(limiter.take('a', limits, t0 + 2), 'hour');
  assert.equal(limiter.take('a', limits, t0 + 61 * 60 * 1000), 'ok', 'an hour later');
  assert.equal(limiter.take('b', limits, t0 + 62 * 60 * 1000), 'day', 'three questions today in all');
  assert.equal(limiter.take('b', limits, t0 + 24 * 60 * 60 * 1000), 'ok', 'the next day');
});

test('only guests are limited; staff questions do not use up the guests\' day', () => {
  const limiter = new QuestionLimiter();
  const limits = { hourly: 1, daily: 2 };
  const t0 = Date.UTC(2026, 11, 10, 8);
  for (let i = 0; i < 5; i++) assert.equal(admitQuestion(limiter, { staff: true, visitor: 'guest:local' }, limits, t0 + i), 'ok', 'staff ask without a limit');
  assert.equal(admitQuestion(limiter, { staff: false, visitor: 'guest:a' }, limits, t0 + 10), 'ok');
  assert.equal(admitQuestion(limiter, { staff: false, visitor: 'guest:a' }, limits, t0 + 11), 'hour');
  assert.equal(admitQuestion(limiter, { staff: false, visitor: 'guest:b' }, limits, t0 + 12), 'ok', 'the staff questions were not counted');
  assert.equal(admitQuestion(limiter, { staff: false, visitor: 'guest:c' }, limits, t0 + 13), 'day');
  assert.equal(admitQuestion(limiter, { staff: true, visitor: 'guest:c' }, limits, t0 + 14), 'ok', 'staff still ask after the guests\' day is used up');
});

test('the client sends tools with the privacy settings and reads tool calls', async () => {
  let sent: Record<string, unknown> = {};
  const client = openRouterClient({
    apiKey: 'test-key-not-real', model: 'fake/model', sleep: async () => undefined,
    fetch: async (_url, init) => {
      sent = JSON.parse(String(init?.body));
      return Response.json({
        model: 'fake/model', usage: { prompt_tokens: 50, completion_tokens: 5, cost: 0.001 },
        choices: [{ message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'count_by', arguments: '{"dimension":"canton"}' } }] } }],
      });
    },
  });
  const reply = await client.converse({ messages: [{ role: 'user', content: 'Where?' }], tools: [{ name: 'count_by', description: 'd', parameters: { type: 'object' } }] });
  assert.deepEqual(reply.toolCalls, [{ id: 'c1', name: 'count_by', arguments: '{"dimension":"canton"}' }]);
  assert.equal(reply.text, '');
  assert.deepEqual(sent.provider, { data_collection: 'deny', require_parameters: true });
  assert.equal(sent.tool_choice, 'auto');
  assert.deepEqual(sent.tools, [{ type: 'function', function: { name: 'count_by', description: 'd', parameters: { type: 'object' } } }]);
  assert.equal(client.usage.cost_usd, 0.001);
});

/** A response that streams the given server-sent events, split at awkward places as a network would. */
function eventStream(events: unknown[]): Response {
  const text = [': OPENROUTER PROCESSING', '', ...events.flatMap(event => [`data: ${JSON.stringify(event)}`, '']), 'data: [DONE]', ''].join('\n');
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 37) controller.enqueue(bytes.slice(at, at + 37));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

test('a streamed answer arrives in pieces, and tool calls are put together from theirs', async () => {
  let sent: Record<string, unknown> = {};
  const replies = [
    eventStream([
      { model: 'fake/model', choices: [{ delta: { content: 'Grüezi ' } }] },
      { choices: [{ delta: { content: 'Zürich' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'count_', arguments: '{"dimen' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'by', arguments: 'sion":"role"}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'trend', arguments: '{}' } }] } }] },
      { choices: [], usage: { prompt_tokens: 40, completion_tokens: 8, cost: 0.002 } },
    ]),
    new Response('{"error":"busy"}', { status: 503 }),
    eventStream([{ choices: [{ delta: { content: 'Again' } }] }]),
  ];
  const client = openRouterClient({
    apiKey: 'test-key-not-real', model: 'fake/model', sleep: async () => undefined,
    fetch: async (_url, init) => { sent = JSON.parse(String(init?.body)); return replies.shift()!; },
  });
  const pieces: string[] = [];
  const reply = await client.converse({ messages: [{ role: 'user', content: 'Where?' }], tools: [], onText: text => pieces.push(text) });
  assert.equal(sent.stream, true);
  assert.deepEqual(sent.provider, { data_collection: 'deny', require_parameters: true });
  assert.deepEqual(pieces, ['Grüezi ', 'Zürich']);
  assert.equal(reply.text, 'Grüezi Zürich');
  assert.deepEqual(reply.toolCalls, [{ id: 'c1', name: 'count_by', arguments: '{"dimension":"role"}' }, { id: 'c2', name: 'trend', arguments: '{}' }]);
  assert.equal(client.usage.cost_usd, 0.002);

  // An error before the first text is retried; the retry streams as usual.
  const again: string[] = [];
  const retried = await client.converse({ messages: [{ role: 'user', content: 'Again?' }], tools: [], onText: text => again.push(text) });
  assert.deepEqual(again, ['Again']);
  assert.equal(retried.text, 'Again');
});

test('a stream that breaks after its first text is not retried, so no text is shown twice', async () => {
  let calls = 0;
  const client = openRouterClient({
    apiKey: 'test-key-not-real', model: 'fake/model', sleep: async () => undefined,
    fetch: async () => { calls++; return eventStream([{ choices: [{ delta: { content: 'Half an ans' } }] }, { error: { message: 'provider went away' } }]); },
  });
  await assert.rejects(client.converse({ messages: [{ role: 'user', content: 'Where?' }], tools: [], onText: () => undefined }), /provider went away/);
  assert.equal(calls, 1);
});

test('a stream that falls silent is given up and asked again', async () => {
  const reasons: string[] = [];
  let calls = 0;
  const client = openRouterClient({
    apiKey: 'test-key-not-real', model: 'fake/model', sleep: async () => undefined, stallMs: 20, onRetry: reason => reasons.push(reason),
    fetch: async (_url, init) => {
      if (calls++) return eventStream([{ choices: [{ delta: { content: 'Here' } }] }]);
      // Only a keep-alive comment, then nothing until the request is aborted.
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(': OPENROUTER PROCESSING\n\n'));
          init!.signal!.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      }));
    },
  });
  const reply = await client.converse({ messages: [{ role: 'user', content: 'Where?' }], tools: [], onText: () => undefined });
  assert.equal(reply.text, 'Here');
  assert.deepEqual(reasons, ['nothing received for 0.02 s']);
});

test('AI Radar answers from the tools on the demo data', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-radar-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 600 });

  // Names turn into ids, with other names of a canton and accents ignored.
  const zurich = await findValues(db, 'canton', 'zurich');
  assert.equal(zurich.matches[0].id, 'ZH');
  const python = await findValues(db, 'skill', 'python');
  assert.equal(python.matches[0].label, 'Python');
  assert.equal(python.matches[0].type, 'programming language');
  const roles = await findValues(db, 'role', '');
  assert.ok(roles.matches.length > 3 && roles.matches.every((row, index) => index === 0 || row.it_jobs <= roles.matches[index - 1].it_jobs), 'empty text: the largest first');

  // The page's filter is read and checked like the page reads it.
  const page = await pageContext(db, '/builder?x=role&canton=ZH&entry=1&canton=XX');
  assert.deepEqual(page.tools, { canton: ['ZH'], beginners: true });
  assert.match(page.selection, /Zürich · open to beginners/);

  const model = scriptedModel([
    () => ({ toolCalls: [call('c1', 'find_values', { kind: 'canton', text: 'Zürich' })] }),
    () => ({ text: 'Let me count.', toolCalls: [
      call('c2', 'count_by', { dimension: 'role', filter: { canton: ['ZH'], beginners: true } }),
      call('c3', 'key_figures', { filter: { canton: ['ZH'], skill: ['tech:no-such-skill'] } }),
      call('c4', 'count_by', { dimension: 'role', filter: { canton: ['ZH'], beginners: true } }),
      call('c5', 'what_to_learn', { filter: {} }),
      call('c6', 'trend', { dimension: 'canton' }),
      call('c7', 'count_by', { dimension: 'canton', split_by: 'entry', top: 5 }),
      call('c8', 'nonsense', {}),
      { id: 'c9', name: 'count_by', arguments: '{not json' },
      call('c10', 'rising_and_falling', { months: 3 }),
    ] }),
    () => ({ text: 'In Zürich, **most beginner jobs** are in software development (demo data).' }),
  ]);
  const events: RadarEvent[] = [];
  const done = await askRadar({
    db, kind: 'demo', client: model, emit: event => events.push(event),
    request: { question: 'Which roles hire beginners in Zürich?', history: [], page: '/?canton=BE', voice: false },
  });
  assert.equal(done.rounds, 3);
  assert.equal(done.calls, 10);
  assert.equal(done.usage.input_tokens, 300);

  // The system prompt names the data and the page's filter.
  const system = model.requests[0].messages[0];
  assert.equal(system.role, 'system');
  assert.match(String(system.content), /invented demo data: 600 generated/);
  assert.match(String(system.content), /"canton":\["BE"\]/);

  // Results go back to the model; unknown ids and tools are reported, not guessed.
  const results = toolResults(model.requests[2]);
  assert.equal(results.length, 10);
  assert.equal(results[0].matches[0].id, 'ZH');
  const byRole = results[1];
  const zurichBeginners = await readFilter(db, searchQuery(new URLSearchParams('canton=ZH&entry=1')));
  assert.equal(byRole.total_jobs, (await jobList(db, zurichBeginners)).total, 'the count equals the job list for the same filter');
  assert.ok(byRole.rows.length > 0 && byRole.rows.every((row: { jobs: number }) => row.jobs > 0));
  assert.deepEqual(results[2].unknown_values, ['skill=tech:no-such-skill']);
  assert.equal(typeof results[2].open_to_beginners.percent, 'number');
  assert.ok(Array.isArray(results[3].rows), 'a repeated call is answered again');
  assert.ok(results[4].technologies.length > 0);
  assert.equal(results[5].series.length, 4);
  assert.equal(results[6].columns.length, 2, 'open to beginners: yes and no');
  assert.match(results[7].error, /Unknown tool/);
  assert.match(results[8].error, /not valid JSON/);
  assert.ok(results[9].postings_now > 0 && Array.isArray(results[9].rising_skills), 'changes with the size of each period');

  // The panel gets progress, at most four figures without repeats, and the answer last.
  const statuses = events.filter(event => event.type === 'status').map(event => event.text);
  assert.ok(statuses.includes('Looking up “Zürich”…') && statuses.includes('Counting jobs by role family…'));
  const figures = events.flatMap(event => (event.type === 'figure' ? [event.figure] : []));
  assert.equal(figures.length, RADAR_LIMITS.figures);
  assert.deepEqual(figures.map(figure => figure.kind), ['bars', 'numbers', 'bars', 'trend']);
  assert.equal(new Set(figures.map(figure => figure.id)).size, figures.length);
  const bars = figures[0];
  assert.ok(bars.kind === 'bars' && bars.rows.every(row => row.href?.startsWith('/jobs?') && row.href.includes('canton=ZH')));
  assert.deepEqual(bars.links.map(link => link.label), ['Open in Builder', 'Show jobs']);
  assert.match(bars.links[0].href, /^\/builder\?.*x=role/);
  // Each figure names the page the Tour shows it on, with the same filter, and the panel there.
  assert.deepEqual(figures.map(figure => figure.view?.target), ['result', 'key-figures', 'technologies', 'result']);
  assert.equal(bars.view?.href, bars.links[0].href);
  assert.match(figures[1].view?.href ?? '', /^\/\?(.*&)?canton=ZH/);
  assert.match(figures[3].view?.href ?? '', /^\/builder\?.*view=trend/);
  assert.match(bars.note, /Zürich · open to beginners · demo data · 9 Dec 2026 · \d+ jobs/);
  assert.deepEqual(events.at(-1), { type: 'answer', text: 'In Zürich, **most beginner jobs** are in software development (demo data).' });

  // The text streams; what the model wrote before calling tools is dropped again, and the answer's pieces add up to it.
  const kinds = events.map(event => event.type);
  const reset = kinds.indexOf('reset');
  assert.equal(kinds.filter(kind => kind === 'reset').length, 1, 'only the round with text before its tool calls is reset');
  assert.equal(events.slice(0, reset).flatMap(event => (event.type === 'delta' ? [event.text] : [])).join(''), 'Let me count.');
  const lastDeltas = events.slice(reset + 1).flatMap(event => (event.type === 'delta' ? [event.text] : []));
  assert.equal(lastDeltas.join(''), 'In Zürich, **most beginner jobs** are in software development (demo data).');

  // No posting text and no job title is ever sent to the model. A title that is part of a catalogue label
  // ("DevOps Engineer" in "Cloud / DevOps Engineer") may appear as that label, so only the other titles are checked.
  const sent = JSON.stringify(model.requests);
  const labels = (await db.query<{ label: string }>(`SELECT label_en AS label FROM radar_role_family_catalog
    UNION SELECT label_en FROM radar_occupations UNION SELECT label_en FROM radar_skills`)).rows.map(row => row.label.toLowerCase());
  const postings = (await db.query<{ title: string; text: string }>('SELECT DISTINCT title, text_clean AS text FROM radar_jobs ORDER BY title LIMIT 300')).rows;
  const titles = postings.filter(posting => !labels.some(label => label.includes(posting.title.toLowerCase())));
  assert.ok(titles.length > 50, 'enough titles to check');
  for (const posting of titles) assert.ok(!sent.includes(posting.title), `a job title reached the model: ${posting.title}`);
  for (const posting of postings) assert.ok(!sent.includes(posting.text.slice(0, 60)), 'a posting text reached the model');
});

test('a question never runs on: the last round asks for an answer', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-radar-rounds-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 200 });
  const model = scriptedModel([request => (request.toolChoice === 'none'
    ? { text: 'Enough.' } : { toolCalls: [call(`c${Math.random()}`, 'find_values', { kind: 'role', text: 'data' })] })]);
  const events: RadarEvent[] = [];
  const done = await askRadar({ db, kind: 'demo', client: model, emit: event => events.push(event), request: { question: 'Loop?', history: [], page: '/', voice: false } });
  assert.equal(done.rounds, RADAR_LIMITS.rounds + 1);
  assert.equal(model.requests.at(-1)?.toolChoice, 'none');
  assert.deepEqual(events.at(-1), { type: 'answer', text: 'Enough.' });
});

test('an answer with a number no tool returned gets one round to correct it, then a note', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-radar-check-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 200 });
  const jobsIn = (request: ConverseRequest) => toolResults(request)[0]?.it_jobs as number;
  const ask = async (steps: Step[]) => {
    const model = scriptedModel(steps);
    const events: RadarEvent[] = [];
    const done = await askRadar({ db, kind: 'demo', client: model, emit: event => events.push(event), request: { question: 'How many IT jobs?', history: [], page: '/', voice: false } });
    return { model, events, done };
  };

  // A wrong number, then the right one.
  const fixed = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    () => ({ text: 'There are **987** IT jobs (demo data).' }),
    request => ({ text: `There are **${jobsIn(request)}** IT jobs (demo data).` }),
  ]);
  const jobs = jobsIn(fixed.model.requests[2]);
  assert.ok(jobs > 12 && jobs !== 987);
  assert.deepEqual(fixed.done.check, { corrected: true, ungrounded: [] });
  assert.deepEqual(fixed.events.at(-1), { type: 'answer', text: `There are **${jobs}** IT jobs (demo data).` });
  const kinds = fixed.events.map(event => event.type);
  assert.ok(kinds.lastIndexOf('reset') > kinds.indexOf('delta'), 'the unchecked text is taken back');
  assert.ok(fixed.events.some(event => event.type === 'status' && event.text === 'Checking the numbers…'));
  const told = fixed.model.requests[2].messages.at(-1);
  assert.equal(told?.role, 'user');
  assert.match(String(told?.content), /^Automatic check, not from the user: these numbers .*: 987\./);

  // Still wrong after the correction: the answer says so, in its own language.
  const noted = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    () => ({ text: 'Es gibt **987** IT-Stellen (Demodaten).' }),
  ]);
  assert.deepEqual(noted.done.check, { corrected: true, ungrounded: ['987'] });
  assert.match(noted.done.answer, /^Es gibt \*\*987\*\* IT-Stellen \(Demodaten\)\.\n\nPrüfung: Die Zahl 987 wurde in den Daten nicht gefunden\./);
  assert.equal(noted.model.requests.length, 3, 'one correction round only');

  // Words in another writing system are corrected the same way; grounded numbers and small words pass.
  const stray = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    request => ({ text: `Для新人: **${jobsIn(request)}** IT-вакансий, top 5 (демо-данные).` }),
    request => ({ text: `Для новичков: **${jobsIn(request)}** IT-вакансий (демо-данные).` }),
  ]);
  assert.equal(stray.done.check?.corrected, true);
  assert.match(String(stray.model.requests[2].messages.at(-1)?.content), /another writing system: 新人/);
  assert.doesNotMatch(stray.done.answer, /新/);
});

test('Chat answers end with follow-up questions, split off before the number check', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-radar-follow-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 200 });
  const model = scriptedModel([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    request => ({ text: `There are **${toolResults(request)[0].it_jobs}** IT jobs (demo data).\n>> What about the 987 newest jobs? | Who hires beginners?` }),
  ]);
  const events: RadarEvent[] = [];
  const done = await askRadar({ db, kind: 'demo', client: model, emit: event => events.push(event), request: { question: 'How many IT jobs?', history: [], page: '/', voice: false } });
  assert.match(String(model.requests[0].messages[0].content), /starts with ">>"/);
  assert.ok(!model.requests[0].tools?.some(tool => tool.name === 'present'), 'Chat has no present tool');
  assert.deepEqual(done.check, { corrected: false, ungrounded: [] });
  assert.doesNotMatch(done.answer, />>/);
  assert.deepEqual(events.slice(-2), [
    { type: 'answer', text: done.answer },
    { type: 'followUps', questions: ['What about the 987 newest jobs?', 'Who hires beginners?'] },
  ]);
});

test('Tour and Grains answer with a checked script: one retry, then plain text', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-radar-script-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await buildDemo(db, { asOf: '2026-12-09', jobs: 200 });
  const jobsIn = (request: ConverseRequest) => toolResults(request)[0]?.it_jobs as number;
  const ask = async (steps: Step[], mode: 'tour' | 'grains' = 'tour') => {
    const model = scriptedModel(steps);
    const events: RadarEvent[] = [];
    const done = await askRadar({ db, kind: 'demo', client: model, emit: event => events.push(event), request: { question: 'How many IT jobs?', history: [], page: '/', voice: false, mode } });
    return { model, events, done };
  };
  const present = (id: string, script: unknown) => ({ toolCalls: [call(id, 'present', script)] });

  // A wrong number and a figure that does not exist, then a script that passes; its slips are left out.
  const shown = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    () => present('p1', { steps: [{ say: 'There are **987** IT jobs.', figure: 'figure-9' }], follow_ups: [] }),
    request => present('p2', {
      steps: [
        { say: `There are **${jobsIn(request)}** IT jobs in the demo data.`, figure: 'figure-1', cues: [{ word: 'IT jobs', row: 'IT jobs' }, { word: 'salary', row: 'IT jobs' }] },
        { say: 'Many of them are open to beginners.', figure: 'figure-1', cues: [{ word: 'beginners', row: 'No such row' }] },
      ],
      follow_ups: ['Which canton has the most?', 'which canton has the most?', 'x'.repeat(200), 'Who hires beginners?'],
    }),
  ]);
  const first = shown.model.requests[1];
  assert.ok(first.tools?.some(tool => tool.name === 'present'), 'Tour has the present tool');
  assert.match(String(first.messages[0].content), /Give the answer with the present tool/);
  assert.equal(toolResults(first)[0].figure, 'figure-1', 'the model learns the id of each figure');
  const retry = toolResults(shown.model.requests[2]).at(-1).error;
  assert.equal(shown.model.requests[2].messages.at(-1)?.role, 'tool');
  assert.match(retry, /step 1: 987 does not appear in any tool result\. step 1: there is no figure "figure-9"; use one of figure-1\. Call present again/);
  const jobs = jobsIn(shown.model.requests[2]);
  const script = shown.events.find(event => event.type === 'script');
  assert.deepEqual(script, { type: 'script', steps: [
    { say: `There are **${jobs}** IT jobs in the demo data.`, figure: 'figure-1', cues: [{ word: 'IT jobs', row: 'IT jobs' }] },
    { say: 'Many of them are open to beginners.', figure: 'figure-1', cues: [{ word: 'beginners', row: null }, { word: 'Open to beginners', row: 'Open to beginners' }] },
  ] });
  assert.deepEqual(shown.events.slice(-2), [
    { type: 'answer', text: `There are **${jobs}** IT jobs in the demo data.\nMany of them are open to beginners.` },
    { type: 'followUps', questions: ['Which canton has the most?', 'Who hires beginners?'] },
  ]);
  assert.deepEqual(shown.done.script, { steps: 2, tries: 2, dropped: ['step 1: cue "salary" is not in its sentence', 'step 2: row "No such row" is not in figure-1'] });

  // Two failed scripts: the answer is written as text, with tools off, and checked as text.
  const written = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {})] }),
    () => present('p1', { steps: [{ say: 'There are 987 IT jobs.' }] }),
    () => present('p2', { steps: [{ say: '' }] }),
    request => (request.toolChoice === 'none' ? { text: `There are **${jobsIn(request)}** IT jobs (demo data).` } : present('p3', {})),
  ], 'grains');
  assert.equal(written.model.requests.length, 4);
  assert.equal(written.model.requests[3].toolChoice, 'none');
  assert.match(toolResults(written.model.requests[3]).at(-1).error, /step 1: "say" is empty\. Write the answer as plain text instead/);
  assert.ok(!written.events.some(event => event.type === 'script'));
  assert.deepEqual(written.events.at(-1), { type: 'answer', text: `There are **${jobsIn(written.model.requests[3])}** IT jobs (demo data).` });

  // present called together with data tools is sent back, and the data tools still run.
  const early = await ask([
    () => ({ toolCalls: [call('c1', 'key_figures', {}), call('p1', 'present', { steps: [{ say: 'Soon.' }] })] }),
    request => present('p2', { steps: [{ say: `There are ${jobsIn(request)} IT jobs.`, figure: 'figure-1' }], follow_ups: [] }),
  ]);
  assert.match(toolResults(early.model.requests[1])[1].error, /Call present alone/);
  assert.equal(early.done.script?.steps, 1);
  assert.ok(!early.events.some(event => event.type === 'followUps'), 'no follow-ups, no event');
});

test('the waiting card moves forward through its phases and knows the usual time', () => {
  let phase = 0;
  for (const event of ['status', 'figure', 'status'] as const) phase = phaseAfter(phase, event);
  assert.equal(phase, 2, 'a later tool call does not take a phase back');
  assert.equal(phaseAfter(0, 'status'), 1);
  assert.equal(phaseAfter(0, 'delta'), 2);
  assert.equal(usualSeconds([]), null);
  assert.equal(usualSeconds([30, 10, 12]), 12);
});
