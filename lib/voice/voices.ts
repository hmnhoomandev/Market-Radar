// The voices a user can pick for AI Radar (docs/radar-plan.md E12, user request 2026-12-10): ElevenLabs premade
// voices, three female and three male. The page sends only a key from this list; the server maps it to the voice
// id, so no other voice can be asked for. Each has a short sample in public/voices/ (scripts/voice-samples.ts), so
// listening to them costs no credits. No server imports.

export type Voice = { key: string; name: string; gender: 'female' | 'male'; note: string; id: string };

export const VOICES: Voice[] = [
  { key: 'sarah', name: 'Sarah', gender: 'female', note: 'calm, confident', id: 'EXAVITQu4vr4xnSDxMaL' },
  { key: 'alice', name: 'Alice', gender: 'female', note: 'clear, British', id: 'Xb7hH8MSUJpSbSDYk0k2' },
  { key: 'matilda', name: 'Matilda', gender: 'female', note: 'warm, friendly', id: 'XrExE9yKIg1WjnnlVkGX' },
  { key: 'george', name: 'George', gender: 'male', note: 'warm storyteller', id: 'JBFqnCBsd6RMkjVDRZzb' },
  { key: 'brian', name: 'Brian', gender: 'male', note: 'deep, steady', id: 'nPczCjzI2devNBz1zQrb' },
  { key: 'daniel', name: 'Daniel', gender: 'male', note: 'clear, British', id: 'onwK4e9ZLuTAKqWW03F9' },
];

/** A voice of the list by its key; anything else is no voice. */
export const voiceByKey = (key: unknown) => VOICES.find(voice => voice.key === key) ?? null;
export const voiceSample = (key: string) => `/voices/${key}.mp3`;
