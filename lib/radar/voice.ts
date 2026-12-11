// The spoken answer (docs/radar-plan.md E8): after the text, one ElevenLabs call speaks the answer's words and
// returns the timing of each word, so the page can highlight the word being spoken. Only the server's own answer
// is ever spoken: the browser cannot send text to be read, so nobody can use the route to spend credits.

import type { Speech } from '../voice/elevenlabs';
import { speechPlan, wordTimes } from './speech';
import type { RadarEvent } from './types';

export type SpeakOptions = {
  /** The text-to-speech call (lib/voice/elevenlabs.ts `speak`; a fake in tests). */
  speak: (text: string) => Promise<Speech>;
  /** Whether so many more characters may be spoken today (always for staff). */
  allow: (characters: number) => boolean;
};

export async function spokenAnswer(answer: string, { speak, allow }: SpeakOptions): Promise<Extract<RadarEvent, { type: 'speech' }>> {
  const plan = speechPlan(answer);
  if (!plan.words.length) return { type: 'speech', audio: null, words: [], note: 'There is nothing to read aloud in this answer.' };
  if (!allow(plan.text.length)) return { type: 'speech', audio: null, words: [], note: 'The voice has read all it can for guests today; the answers stay in text.' };
  try {
    const speech = await speak(plan.text);
    console.info(`[radar] voice · ${plan.text.length} characters`);
    return { type: 'speech', audio: speech.audio, words: wordTimes(plan, speech.alignment) };
  } catch (error) {
    console.error('[radar] no voice:', error instanceof Error ? error.message : error);
    return { type: 'speech', audio: null, words: [], note: 'The voice is not available just now.' };
  }
}
