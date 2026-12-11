// AI Radar's voice (docs/radar-plan.md E3, E8, E9): what is spoken, how word timings map back to the text, the
// guests' daily voice budget, and the ElevenLabs client against a fake ElevenLabs. No real calls.

import { dictation, realtimeUrl, toPcm16, type DictationSocket } from '../lib/voice/realtime';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRadarRequest, VoiceBudget } from '../lib/radar/guard';
import { parseRich, speechPlan, wordTimes } from '../lib/radar/speech';
import { spokenAnswer } from '../lib/radar/voice';
import { DEFAULT_SPEECH_MODEL, DEFAULT_VOICE, realtimeToken, speak, VoiceError } from '../lib/voice/elevenlabs';
import { VOICES, voiceByKey, voiceSample } from '../lib/voice/voices';

const ANSWER = [
  'In **Zürich**, 71 jobs are open to beginners (demo data).',
  '',
  '- **SQL / relational databases**: 25%',
  '- Office suite: 31%',
  '',
  '## What it means',
  'Learn SQL first.',
].join('\n');

/** Character timings as ElevenLabs would return them: every character 0.05 s. */
const timings = (text: string) => {
  const characters = text.split('');
  return { characters, character_start_times_seconds: characters.map((_, index) => index * 0.05), character_end_times_seconds: characters.map((_, index) => (index + 1) * 0.05) };
};

test('an answer is read as paragraphs, lists and bold, each piece keeping its place in the text', () => {
  const blocks = parseRich(ANSWER);
  assert.deepEqual(blocks.map(block => block.kind), ['p', 'ul', 'p']);
  for (const block of blocks) for (const line of block.lines) for (const run of line) {
    assert.equal(ANSWER.slice(run.at, run.at + run.text.length), run.text, 'a run points at its own text');
  }
  assert.deepEqual(blocks[1].lines[0].map(run => [run.text, run.bold]), [['SQL / relational databases', true], [': 25%', false]]);
  assert.equal(blocks[2].lines[0][0].text, 'What it means', 'a heading mark is not shown');
});

test('what is spoken: the words without markup, a pause after each line, and each word found again in the answer', () => {
  const plan = speechPlan(ANSWER);
  assert.equal(plan.text, [
    'In Zürich, 71 jobs are open to beginners (demo data).',
    'SQL / relational databases: 25%.',
    'Office suite: 31%.',
    'What it means.',
    'Learn SQL first.',
  ].join('\n'));
  // "/" is not a word; every word is the same in the spoken text and in the answer.
  assert.equal(plan.words.length, 23);
  for (const word of plan.words) {
    const said = plan.text.slice(word.said, word.saidEnd);
    assert.equal(ANSWER.slice(word.from, word.to).replaceAll('*', ''), said);
  }
  assert.deepEqual(plan.words.slice(0, 3).map(word => ANSWER.slice(word.from, word.to)), ['In', 'Zürich**,', '71']);

  // A long answer is read in whole lines up to the limit.
  const short = speechPlan(ANSWER, 90);
  assert.equal(short.text, 'In Zürich, 71 jobs are open to beginners (demo data).\nSQL / relational databases: 25%.');
  assert.equal(speechPlan('**   **\n\n- \n').words.length, 0);
});

test('word timings come from the character timings, or are spread over the audio when they do not line up', () => {
  const plan = speechPlan('Grüezi **Zürich**: 71 jobs.');
  assert.deepEqual(wordTimes(plan, timings(plan.text)), [[0, 0.3], [0.35, 0.7], [0.75, 0.85], [0.9, 1.15]]);
  const odd = timings(plan.text.toUpperCase() + '!');
  const spread = wordTimes(plan, odd);
  assert.equal(spread.length, 4);
  assert.ok(spread.every(([start, end], index) => start < end && (index === 0 || start >= spread[index - 1][1])), 'in order and not overlapping');

  // A character of two UTF-16 units still lines up.
  const emoji = speechPlan('Top 🚀 SQL');
  const characters = ['T', 'o', 'p', ' ', '🚀', ' ', 'S', 'Q', 'L', '.'];
  const times = wordTimes(emoji, { characters, character_start_times_seconds: characters.map((_, index) => index), character_end_times_seconds: characters.map((_, index) => index + 1) });
  assert.deepEqual(times, [[0, 3], [6, 9]]);
});

test('the spoken answer: audio with one timing per word, or a note when the voice cannot speak', async () => {
  const sent: string[] = [];
  const fake = async (text: string) => { sent.push(text); return { audio: 'AAAA', alignment: timings(text) }; };
  const event = await spokenAnswer(ANSWER, { speak: fake, allow: () => true });
  assert.equal(event.audio, 'AAAA');
  assert.equal(event.words.length, speechPlan(ANSWER).words.length);
  assert.deepEqual(sent, [speechPlan(ANSWER).text], 'only the answer\'s own words are spoken');

  const refused = await spokenAnswer(ANSWER, { speak: fake, allow: () => false });
  assert.equal(refused.audio, null);
  assert.match(String(refused.note), /for guests today/);
  assert.equal(sent.length, 1, 'no call once the day\'s budget is used');

  const broken = await spokenAnswer(ANSWER, { speak: async () => { throw new VoiceError('HTTP 401', 401); }, allow: () => true });
  assert.equal(broken.audio, null);
  assert.match(String(broken.note), /not available/);
});

test('guests share a daily voice budget in characters; the next day starts again', () => {
  const budget = new VoiceBudget();
  const day = Date.UTC(2026, 11, 10, 9);
  assert.equal(budget.take(600, 1000, day), true);
  assert.equal(budget.take(500, 1000, day), false, 'would pass the limit');
  assert.equal(budget.take(400, 1000, day), true);
  assert.equal(budget.take(1, 1000, day), false);
  assert.equal(budget.take(900, 1000, day + 24 * 60 * 60 * 1000), true);
});

test('the voice is asked for with a plain true; anything else means text only', () => {
  assert.equal((parseRadarRequest({ question: 'Hi', voice: true }) as { voice: boolean }).voice, true);
  for (const voice of ['true', 1, undefined, null]) assert.equal((parseRadarRequest({ question: 'Hi', voice }) as { voice: boolean }).voice, false);
});

test('the voice list has female and male voices with distinct keys and ids, and a sample each', () => {
  assert.ok(VOICES.some(item => item.gender === 'female') && VOICES.some(item => item.gender === 'male'));
  assert.equal(new Set(VOICES.map(item => item.key)).size, VOICES.length);
  assert.equal(new Set(VOICES.map(item => item.id)).size, VOICES.length);
  assert.ok(VOICES.some(item => item.id === DEFAULT_VOICE), 'the default voice is one of the list');
  for (const item of VOICES) {
    assert.match(item.key, /^[a-z]+$/);
    assert.ok(existsSync(`public${voiceSample(item.key)}`), `public/voices/${item.key}.mp3`);
  }
});

test('the picked voice is a key from the list; anything else means the server default', () => {
  const speaker = (value: unknown) => (parseRadarRequest({ question: 'Hi', voice: true, speaker: value }) as { speaker: string | null }).speaker;
  assert.equal(speaker('sarah'), 'sarah');
  assert.equal(voiceByKey(speaker('brian'))?.gender, 'male');
  for (const value of ['Sarah', 'EXAVITQu4vr4xnSDxMaL', '../george', 1, undefined, null, {}]) assert.equal(speaker(value), null);
});

test('the ElevenLabs client sends the key, voice and model, and checks what comes back', async () => {
  let url = '', init: RequestInit | undefined;
  const reply = (body: unknown, status = 200) => async (input: string | URL | Request, options?: RequestInit) => {
    url = String(input); init = options;
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  const speech = await speak('Hallo Zürich.', { apiKey: 'test-key-not-real', fetch: reply({ audio_base64: 'SUQz', alignment: timings('Hallo Zürich.') }) });
  assert.equal(speech.audio, 'SUQz');
  assert.match(url, new RegExp(`/v1/text-to-speech/${DEFAULT_VOICE}/with-timestamps\\?output_format=mp3_44100_128$`));
  assert.equal(new Headers(init?.headers).get('xi-api-key'), 'test-key-not-real');
  const body = JSON.parse(String(init?.body));
  assert.equal(body.model_id, DEFAULT_SPEECH_MODEL);
  assert.equal(body.text, 'Hallo Zürich.');
  await speak('Hallo Zürich.', { apiKey: 'k', voice: voiceByKey('alice')?.id, fetch: reply({ audio_base64: 'SUQz', alignment: timings('Hallo Zürich.') }) });
  assert.match(url, /\/v1\/text-to-speech\/Xb7hH8MSUJpSbSDYk0k2\/with-timestamps/);

  await assert.rejects(speak('x', { apiKey: 'k', fetch: reply({ audio_base64: 'SUQz', alignment: null }) }), /no timings/);
  await assert.rejects(speak('x', { apiKey: 'k', fetch: reply({ detail: { message: 'quota exceeded' } }, 401) }), (error: VoiceError) => error.status === 401 && /quota exceeded/.test(error.message));
  await assert.rejects(speak('x', { apiKey: 'k', fetch: async () => { throw new TypeError('fetch failed'); } }), /could not reach ElevenLabs/);
  await assert.rejects(speak('x', { apiKey: '', fetch: reply({}) }), /not set up/);

  assert.equal(await realtimeToken(35, { apiKey: 'test-key-not-real', fetch: reply({ token: 'one-use' }) }), 'one-use');
  assert.match(url, /\/v1\/single-use-token\/realtime_scribe\?max_session_duration_seconds=35$/);
  assert.equal(init?.method, 'POST');
  assert.equal(new Headers(init?.headers).get('xi-api-key'), 'test-key-not-real');
  await assert.rejects(realtimeToken(35, { apiKey: 'k', fetch: reply({}) }), /no token/);
});

test('the browser connects with the single-use token and sends 16 kHz 16-bit sound', () => {
  assert.match(realtimeUrl('a b'), /^wss:.*model_id=scribe_v3_live&audio_format=pcm_16000&commit_strategy=manual&token=a%20b$/);
  const pcm = toPcm16(new Float32Array(4800).fill(0.5), 48_000);
  assert.equal(pcm.length, 1600 * 2, 'three samples of 48 kHz become one of 16 kHz');
  assert.equal(new DataView(pcm.buffer).getInt16(0, true), 16384);
  assert.equal(new DataView(toPcm16(new Float32Array([2, -2]), 16_000).buffer).getInt16(2, true), -32767, 'too loud is cut off');
});

function fake() {
  const sent: { audio_base_64: string; commit: boolean }[] = [];
  const heard: string[] = [], ended: string[] = [];
  let closed = false;
  const socket: DictationSocket = { send: data => sent.push(JSON.parse(data)), close: () => { closed = true; }, onmessage: null, onclose: null };
  const link = dictation(socket, { onText: text => heard.push(text), onDone: text => ended.push(`done: ${text}`), onError: () => ended.push('error') });
  const server = (message_type: string, text?: string) => socket.onmessage?.({ data: JSON.stringify({ message_type, text }) });
  return { link, socket, server, sent, heard, ended, closed: () => closed };
}

test('dictation sends the sound once the session starts, shows the text as it comes and ends with the committed words', () => {
  const { link, server, sent, heard, ended, closed } = fake();
  link.audio(new Uint8Array(3200 * 2 + 10));
  assert.equal(sent.length, 0, 'nothing before the session has started');
  server('session_started');
  assert.deepEqual(sent.map(item => [item.commit, atob(item.audio_base_64).length]), [[false, 3200], [false, 3200]]);
  server('partial_transcript', 'Which skills');
  server('partial_transcript', 'Which skills do');
  link.finish();
  assert.deepEqual([sent.at(-1)?.commit, atob(sent.at(-1)!.audio_base_64).length], [true, 10]);
  assert.deepEqual(ended, [], 'the last words are still on their way');
  server('committed_transcript', ' Which skills do beginners need? ');
  assert.deepEqual(heard, ['Which skills', 'Which skills do', 'Which skills do beginners need?']);
  assert.deepEqual(ended, ['done: Which skills do beginners need?']);
  assert.ok(closed());
  link.audio(new Uint8Array(6400));
  assert.equal(sent.length, 3, 'nothing is sent after the end');
});

test('dictation keeps what it heard when the session fails, and says so when it heard nothing', () => {
  const broken = fake();
  broken.server('session_started');
  broken.server('quota_exceeded');
  assert.deepEqual(broken.ended, ['error']);
  const cut = fake();
  cut.server('session_started');
  cut.server('partial_transcript', 'Jobs in Bern');
  cut.socket.onclose?.();
  assert.deepEqual(cut.ended, ['done: Jobs in Bern']);
  const dropped = fake();
  dropped.link.cancel();
  dropped.server('partial_transcript', 'late');
  assert.deepEqual([dropped.ended, dropped.heard, dropped.closed()], [[], [], true]);
});
