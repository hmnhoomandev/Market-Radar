// Makes the short voice samples the AI Radar settings play (public/voices/<key>.mp3), one ElevenLabs call per voice
// of lib/voice/voices.ts. Run it again only when the list changes: npm run voice-samples [-- sarah,george]
// Uses ELEVENLABS_API_KEY from .env.local; the key is never printed.

import { writeFile, mkdir } from 'node:fs/promises';
import { speechModel } from '../lib/voice/elevenlabs';
import { VOICES } from '../lib/voice/voices';

const TEXT = 'Hi, I am AI Radar. Ask me about IT jobs in Switzerland, and I will show you the numbers behind each answer.';

async function main() {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not set (.env.local)');
  const only = new Set((process.argv[2] ?? '').split(',').filter(Boolean));
  await mkdir('public/voices', { recursive: true });
  for (const voice of VOICES.filter(item => !only.size || only.has(item.key))) {
    // A small file is enough for a sample: 22 kHz, 32 kbit/s.
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice.id}?output_format=mp3_22050_32`, {
      method: 'POST', headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: TEXT, model_id: speechModel(), voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.95 } }),
    });
    if (!response.ok) { console.log(`${voice.key}: HTTP ${response.status}`); continue; }
    const audio = Buffer.from(await response.arrayBuffer());
    await writeFile(`public/voices/${voice.key}.mp3`, audio);
    console.log(`${voice.key}: ${Math.round(audio.length / 1024)} KB`);
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
