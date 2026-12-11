// A spoken question (docs/radar-refine-plan.md F1): the browser asks for a single-use token and sends the sound to
// ElevenLabs realtime speech-to-text itself, so the text appears while the user speaks. The key stays here. Guests
// have the same limits as for questions, counted apart, and each session is closed after the longest question.
// Neither sound nor text passes this server; ElevenLabs keeps them by its own rules (the page says so).

import { currentDataset } from '../../../../../lib/data/dataset';
import { admitQuestion, radarEnabled, radarLimits, recordingLimiter, sameSite, visitorOf } from '../../../../../lib/radar/guard';
import { RECORDING_SECONDS } from '../../../../../lib/radar/types';
import { realtimeToken, voiceEnabled } from '../../../../../lib/voice/elevenlabs';

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!radarEnabled() || !voiceEnabled()) return refuse(404, 'Voice questions are not set up. Please type the question.');
  if (!sameSite(request)) return refuse(403, 'Requests from other sites are refused.');

  const dataset = await currentDataset();
  const verdict = admitQuestion(recordingLimiter(), { staff: Boolean(dataset.staff), visitor: visitorOf(request) }, radarLimits());
  if (verdict === 'hour') return refuse(429, 'You have asked many questions in the last hour. Please try again later.');
  if (verdict === 'day') return refuse(429, 'AI Radar has answered all the questions it can take from guests today. Please try again tomorrow.');

  try {
    // A few seconds more than the page records, for the last words.
    const token = await realtimeToken(RECORDING_SECONDS + 5);
    return Response.json({ token }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[radar] no dictation token:', error instanceof Error ? error.message : error);
    return refuse(502, 'Voice questions are not available just now. Please type the question.');
  }
}
