// AI Radar's gate (docs/insights-plan.md I17, I18): whether it is set up, which model it uses, how many
// questions a visitor and the whole app may ask, and the checks on a request before anything is spent.

import { DEFAULT_MODEL } from '../ai/openrouter';
import { voiceByKey } from '../voice/voices';
import { RADAR_LIMITS, RADAR_MODES, type RadarRequest, type RadarTurn } from './types';

/** The panel and the route exist only with an OpenRouter key (V8). */
export const radarEnabled = () => Boolean(process.env.OPENROUTER_API_KEY?.trim());
/** RADAR_MODEL, or the default model; OPENROUTER_MODEL stays for enrichment. */
export const radarModel = () => process.env.RADAR_MODEL?.trim() || DEFAULT_MODEL;

const setting = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
export type QuestionLimits = { hourly: number; daily: number };
export const radarLimits = (): QuestionLimits => ({ hourly: setting('RADAR_HOURLY_LIMIT', 20), daily: setting('RADAR_DAILY_LIMIT', 300) });

const HOUR = 60 * 60 * 1000;

/** Questions per visitor in the last hour and for all visitors per day (UTC). In memory: a restart resets it. */
export class QuestionLimiter {
  private visitors = new Map<string, number[]>();
  private day = { key: '', count: 0 };

  take(visitor: string, limits: QuestionLimits, now = Date.now()): 'ok' | 'hour' | 'day' {
    const dayKey = new Date(now).toISOString().slice(0, 10);
    if (this.day.key !== dayKey) this.day = { key: dayKey, count: 0 };
    if (this.day.count >= limits.daily) return 'day';
    const recent = (this.visitors.get(visitor) ?? []).filter(time => now - time < HOUR);
    if (recent.length >= limits.hourly) {
      this.visitors.set(visitor, recent);
      return 'hour';
    }
    recent.push(now);
    this.visitors.set(visitor, recent);
    this.day.count++;
    if (this.visitors.size > 5000) {
      for (const [key, times] of this.visitors) if (!times.some(time => now - time < HOUR)) this.visitors.delete(key);
    }
    return 'ok';
  }
}

/**
 * Guests share the limits: so many questions per visitor an hour and for all guests a day. Signed-in staff
 * ask without a limit and do not use up the guests' day (docs/radar-plan.md E4).
 */
export function admitQuestion(limiter: QuestionLimiter, asker: { staff: boolean; visitor: string }, limits: QuestionLimits, now = Date.now()) {
  return asker.staff ? 'ok' : limiter.take(asker.visitor, limits, now);
}

/**
 * The characters spoken for guests per day (UTC), so one busy visitor cannot use up the ElevenLabs credits.
 * Staff are not counted. In memory: a restart resets it.
 */
export class VoiceBudget {
  private day = { key: '', used: 0 };

  take(characters: number, limit: number, now = Date.now()) {
    const dayKey = new Date(now).toISOString().slice(0, 10);
    if (this.day.key !== dayKey) this.day = { key: dayKey, used: 0 };
    if (this.day.used + characters > limit) return false;
    this.day.used += characters;
    return true;
  }
}
/** Claude's default (docs/radar-plan.md E3): about 10 to 15 spoken answers a day for all guests together. */
export const voiceDailyCharacters = () => setting('RADAR_VOICE_DAILY_CHARACTERS', 10_000);

// One limiter each per server process; kept on globalThis so that a reload in development does not reset them.
// Spoken questions have their own limiter, so a question asked by voice counts once against the questions (E4).
const store = globalThis as typeof globalThis & { marketRadarLimiter?: QuestionLimiter; marketRadarRecordings?: QuestionLimiter; marketRadarVoice?: VoiceBudget };
export const questionLimiter = () => (store.marketRadarLimiter ??= new QuestionLimiter());
export const recordingLimiter = () => (store.marketRadarRecordings ??= new QuestionLimiter());
export const voiceBudget = () => (store.marketRadarVoice ??= new VoiceBudget());

/** Only this site's own pages may call AI Radar: a page elsewhere must not spend the questions of the day. */
export function sameSite(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!origin) return true;
  try { return Boolean(host && new URL(origin).host === host); } catch { return false; }
}
/** The visitor a guest's limits are counted for. */
export const visitorOf = (request: Request) => `guest:${request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local'}`;

/**
 * A request as the panel sends it, checked: the question (1–600 characters), the last turns of the
 * conversation, and the page the user is on. Returns an error text for anything else.
 */
export function parseRadarRequest(body: unknown): RadarRequest | string {
  if (!body || typeof body !== 'object') return 'The request is not valid.';
  const { question, history, page, voice, speaker, mode } = body as Record<string, unknown>;
  if (typeof question !== 'string' || !question.trim()) return 'Ask a question.';
  if (question.trim().length > RADAR_LIMITS.question) return `A question can have at most ${RADAR_LIMITS.question} characters.`;
  if (history !== undefined && !Array.isArray(history)) return 'The request is not valid.';
  const turns: RadarTurn[] = [];
  for (const item of (history ?? []) as unknown[]) {
    const { role, text } = (item ?? {}) as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') return 'The request is not valid.';
    if (text.trim()) turns.push({ role, text: text.trim().slice(0, RADAR_LIMITS.turn) });
  }
  return { question: question.trim(), history: conversation(turns.slice(-RADAR_LIMITS.history)), page: safePage(page), voice: voice === true, speaker: voiceByKey(speaker)?.key ?? null,
    mode: RADAR_MODES.find(item => item === mode) ?? 'chat' };
}

/** A path of this site (never another site's address), or the Overview. */
export function safePage(page: unknown) {
  return typeof page === 'string' && page.startsWith('/') && !page.startsWith('//') && !page.startsWith('/\\') ? page.slice(0, RADAR_LIMITS.page) : '/';
}

/** The turns as the model expects them: starting with a question, alternating, two in a row joined. */
function conversation(turns: RadarTurn[]) {
  const out: RadarTurn[] = [];
  for (const turn of turns) {
    if (!out.length && turn.role === 'assistant') continue;
    const last = out[out.length - 1];
    if (last && last.role === turn.role) last.text = `${last.text}\n\n${turn.text}`;
    else out.push({ ...turn });
  }
  // The new question follows, so the history ends with an answer.
  if (out.length && out[out.length - 1].role === 'user') out.pop();
  return out;
}
