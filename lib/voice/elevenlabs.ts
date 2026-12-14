// ElevenLabs for AI Radar's voice (docs/radar-plan.md E3, E8, E9): tokens for the browser's live speech-to-text
// (lib/voice/realtime.ts) and text-to-speech with character timings for spoken answers. Ported from HackPowercoder's lib/elevenlabs.ts.
// The key stays on the server (ELEVENLABS_API_KEY, in .env.local only) and is never logged.

const BASE_URL = 'https://api.elevenlabs.io/v1';
/** "George", a premade voice: warm and calm, and clear in Russian, German and English. ELEVENLABS_VOICE_ID overrides it. */
export const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';
export const DEFAULT_SPEECH_MODEL = 'eleven_v4_turbo';
const MAX_AUDIO_BASE64 = 12 * 1024 * 1024;

export const voiceEnabled = () => Boolean(process.env.ELEVENLABS_API_KEY?.trim());
export const voiceId = () => process.env.ELEVENLABS_VOICE_ID?.trim() || DEFAULT_VOICE;
export const speechModel = () => process.env.ELEVENLABS_MODEL?.trim() || DEFAULT_SPEECH_MODEL;

export class VoiceError extends Error {
  constructor(message: string, readonly status: number | null) { super(message); }
}

/** Character timings as ElevenLabs returns them: one entry per character of the text sent. */
export type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };
export type Speech = { audio: string; alignment: Alignment };

type Options = { apiKey?: string; fetch?: typeof fetch; timeoutMs?: number };

function key(options: Options) {
  const apiKey = options.apiKey ?? process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) throw new VoiceError('ElevenLabs is not set up', null);
  return apiKey;
}

async function call(path: string, init: RequestInit, options: Options): Promise<unknown> {
  const apiKey = key(options);
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(`${BASE_URL}${path}`, {
      ...init, headers: { ...init.headers, 'xi-api-key': apiKey }, signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    throw new VoiceError(`could not reach ElevenLabs (${cause ?? (error as Error).name})`, null);
  }
  if (!response.ok) {
    // Error bodies carry a reason and never the key; keep them short.
    const detail = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
    throw new VoiceError(`HTTP ${response.status}: ${detail}`, response.status);
  }
  try { return await response.json(); } catch { throw new VoiceError('the answer is not JSON', response.status); }
}

const numbers = (value: unknown): value is number[] => Array.isArray(value) && value.every(item => typeof item === 'number' && Number.isFinite(item));

/** Speaks the text with the given voice id (or the default) and the model of the settings; returns the MP3 as base64 and the character timings. */
export async function speak(text: string, options: Options & { voice?: string } = {}): Promise<Speech> {
  const body = await call(`/text-to-speech/${encodeURIComponent(options.voice ?? voiceId())}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    // A calm, steady explainer: a little slower than normal, no added drama.
    body: JSON.stringify({ text, model_id: speechModel(), voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.95 } }),
  }, options) as { audio_base64?: unknown; alignment?: Partial<Alignment> | null };
  const alignment = body.alignment;
  if (typeof body.audio_base64 !== 'string' || !body.audio_base64 || body.audio_base64.length > MAX_AUDIO_BASE64) throw new VoiceError('no audio in the answer', 200);
  if (!alignment || !Array.isArray(alignment.characters) || !numbers(alignment.character_start_times_seconds) || !numbers(alignment.character_end_times_seconds)
    || alignment.character_start_times_seconds.length !== alignment.characters.length || alignment.character_end_times_seconds.length !== alignment.characters.length) {
    throw new VoiceError('no timings in the answer', 200);
  }
  return { audio: body.audio_base64, alignment: alignment as Alignment };
}

/**
 * A single-use token for one live dictation session of the browser (lib/voice/realtime.ts), which ElevenLabs closes
 * after `seconds`.
 */
export async function realtimeToken(seconds: number, options: Options = {}): Promise<string> {
  const body = await call(`/single-use-token/realtime_scribe?max_session_duration_seconds=${seconds}`, { method: 'POST' }, options) as { token?: unknown };
  if (typeof body.token !== 'string' || !body.token) throw new VoiceError('no token in the answer', 200);
  return body.token;
}
