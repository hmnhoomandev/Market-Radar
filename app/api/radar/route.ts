// AI Radar (docs/insights-plan.md I14–I20): one question in, progress, figures and the answer streamed back as
// lines of JSON. The session picks the data as on every page, so guests get the demo data (R3). The OpenRouter
// key stays on the server, and the log keeps tokens and cost, never the question.

import { openRouterClient } from '../../../lib/ai/openrouter';
import { currentDataset } from '../../../lib/data/dataset';
import { askRadar } from '../../../lib/radar/engine';
import { admitQuestion, parseRadarRequest, questionLimiter, radarEnabled, radarLimits, radarModel } from '../../../lib/radar/guard';
import type { RadarEvent } from '../../../lib/radar/types';

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!radarEnabled()) return refuse(404, 'AI Radar is not set up.');
  // Only this site's own pages may ask: a page elsewhere must not spend the questions of the day.
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (origin && (!host || new URL(origin).host !== host)) return refuse(403, 'Requests from other sites are refused.');
  if (!request.headers.get('content-type')?.includes('application/json')) return refuse(415, 'Send the question as JSON.');

  let body: unknown;
  try { body = await request.json(); } catch { return refuse(400, 'The request is not valid.'); }
  const question = parseRadarRequest(body);
  if (typeof question === 'string') return refuse(400, question);

  const dataset = await currentDataset();
  const db = dataset.db;
  if (!db) return refuse(503, 'The data is not available right now.');
  // Limits apply to guests only; staff ask without a limit (docs/radar-plan.md E4).
  const visitor = `guest:${request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local'}`;
  const verdict = admitQuestion(questionLimiter(), { staff: Boolean(dataset.staff), visitor }, radarLimits());
  if (verdict === 'hour') return refuse(429, 'You have asked many questions in the last hour. Please try again later.');
  if (verdict === 'day') return refuse(429, 'AI Radar has answered all the questions it can take from guests today. Please try again tomorrow.');

  const client = openRouterClient({ model: radarModel(), timeoutMs: 60_000, retries: 1 });
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: RadarEvent) => controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      try {
        const done = await askRadar({ db, kind: dataset.kind, client, request: question, emit });
        console.info(`[radar] ${dataset.kind} data · ${done.model} · ${done.rounds} rounds · ${done.calls} tool calls · `
          + `${done.usage.input_tokens}+${done.usage.output_tokens} tokens · $${done.usage.cost_usd.toFixed(4)}`);
      } catch (error) {
        console.error('[radar] no answer:', error instanceof Error ? error.message : error);
        emit({ type: 'error', text: 'AI Radar could not answer just now. Please try again in a minute.' });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
}
