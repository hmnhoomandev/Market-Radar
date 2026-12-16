// AI Radar (docs/insights-plan.md I14–I20): one question in, progress, figures and the answer streamed back as
// lines of JSON, then the spoken answer when the voice was asked for (docs/radar-plan.md E8). The session picks
// the data as on every page, so guests get the public copy (R3). The keys stay on the server, and the log keeps
// tokens, cost and spoken characters, never the question.

import { openRouterClient } from '../../../lib/ai/openrouter';
import { currentDataset } from '../../../lib/data/dataset';
import { askRadar } from '../../../lib/radar/engine';
import {
  admitQuestion, parseRadarRequest, questionLimiter, radarEnabled, radarLimits, radarModel, sameSite, visitorOf, voiceBudget, voiceDailyCharacters,
} from '../../../lib/radar/guard';
import type { RadarEvent } from '../../../lib/radar/types';
import { spokenAnswer } from '../../../lib/radar/voice';
import { speak, voiceEnabled } from '../../../lib/voice/elevenlabs';
import { voiceByKey } from '../../../lib/voice/voices';

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!radarEnabled()) return refuse(404, 'AI Radar is not set up.');
  if (!sameSite(request)) return refuse(403, 'Requests from other sites are refused.');
  if (!request.headers.get('content-type')?.includes('application/json')) return refuse(415, 'Send the question as JSON.');

  let body: unknown;
  try { body = await request.json(); } catch { return refuse(400, 'The request is not valid.'); }
  const question = parseRadarRequest(body);
  if (typeof question === 'string') return refuse(400, question);

  const dataset = await currentDataset();
  const db = dataset.db;
  if (!db) return refuse(503, 'The data is not available right now.');
  // Limits apply to guests only; staff ask without a limit (docs/radar-plan.md E4).
  const staff = Boolean(dataset.staff);
  const verdict = admitQuestion(questionLimiter(), { staff, visitor: visitorOf(request) }, radarLimits());
  if (verdict === 'hour') return refuse(429, 'You have asked many questions in the last hour. Please try again later.');
  if (verdict === 'day') return refuse(429, 'AI Radar has answered all the questions it can take from guests today. Please try again tomorrow.');

  const client = openRouterClient({ model: radarModel(), timeoutMs: 60_000, retries: 1, onRetry: reason => console.warn(`[radar] model asked again: ${reason}`) });
  const encoder = new TextEncoder();
  // A stopped answer (a new question, Stop, or a closed page) is not spoken: no credits go to an answer nobody hears.
  let stopped = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let answer = '';
      const emit = (event: RadarEvent) => {
        if (event.type === 'answer') answer = event.text;
        if (!stopped) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };
      const asked = Date.now();
      const seconds = () => `${((Date.now() - asked) / 1000).toFixed(1)} s`;
      try {
        const done = await askRadar({ db, kind: dataset.kind, jobLists: staff, client, request: question, emit });
        console.info(`[radar] ${dataset.kind} data · ${done.model} · ${done.rounds} rounds · ${done.calls} tool calls · `
          + `${done.usage.input_tokens}+${done.usage.output_tokens} tokens · $${done.usage.cost_usd.toFixed(4)} · ${seconds()}`);
        if (question.voice && voiceEnabled() && answer && !stopped) {
          const budget = voiceBudget(), limit = voiceDailyCharacters();
          const voice = voiceByKey(question.speaker)?.id;
          emit(await spokenAnswer(answer, { speak: text => speak(text, { voice }), allow: characters => staff || budget.take(characters, limit) }));
          console.info(`[radar] voice ready after ${seconds()}`);
        }
      } catch (error) {
        console.error('[radar] no answer:', error instanceof Error ? error.message : error);
        emit({ type: 'error', text: 'AI Radar could not answer just now. Please try again in a minute.' });
      } finally {
        if (!stopped) controller.close();
      }
    },
    cancel() { stopped = true; },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
}
