// A spoken question (docs/radar-plan.md E9): the recording goes to ElevenLabs Scribe v3 and the text comes back.
// Guests have the same limits as for questions, counted apart, so a question asked by voice counts once. Neither
// the recording nor its text is kept or logged here; ElevenLabs keeps them by its own rules (the page says so).

import { currentDataset } from '../../../../lib/data/dataset';
import { admitQuestion, radarEnabled, radarLimits, recordingLimiter, sameSite, visitorOf } from '../../../../lib/radar/guard';
import { MAX_RECORDING_BYTES, transcribe, voiceEnabled } from '../../../../lib/voice/elevenlabs';

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
const AUDIO = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/aac']);

export async function POST(request: Request) {
  if (!radarEnabled() || !voiceEnabled()) return refuse(404, 'Voice questions are not set up. Please type the question.');
  if (!sameSite(request)) return refuse(403, 'Requests from other sites are refused.');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_RECORDING_BYTES + 64 * 1024) return refuse(413, 'The recording is too long. Please ask in at most 30 seconds.');

  let form: FormData;
  try { form = await request.formData(); } catch { return refuse(400, 'Send the recording as a form.'); }
  const file = form.get('file');
  if (!(file instanceof Blob)) return refuse(400, 'The recording is missing.');
  if (!AUDIO.has(file.type.toLowerCase().split(';')[0].trim())) return refuse(415, 'This kind of recording is not supported. Please type the question.');
  if (!file.size || file.size > MAX_RECORDING_BYTES) return refuse(413, 'The recording is empty or too long. Please ask in at most 30 seconds.');

  const dataset = await currentDataset();
  const verdict = admitQuestion(recordingLimiter(), { staff: Boolean(dataset.staff), visitor: visitorOf(request) }, radarLimits());
  if (verdict === 'hour') return refuse(429, 'You have asked many questions in the last hour. Please try again later.');
  if (verdict === 'day') return refuse(429, 'AI Radar has answered all the questions it can take from guests today. Please try again tomorrow.');

  try {
    const text = await transcribe(file);
    return Response.json({ text }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[radar] no transcription:', error instanceof Error ? error.message : error);
    return refuse(502, 'The recording could not be turned into text. Please try again or type the question.');
  }
}
