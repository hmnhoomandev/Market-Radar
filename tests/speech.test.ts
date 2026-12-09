import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transcribeApprovedFile } from '../lib/speech';

test('bounded transcription sends audio and returns readable text', async () => {
  process.env.RADAR_OPENAI_API_KEY = 'fixture';
  const file = new File(['synthetic'],'fixture.wav');
  const result = await transcribeApprovedFile(file,async (url,init) => {
    assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
    assert.equal((init?.body as FormData).get('model'),'gpt-transcribe');
    return Response.json({text:' Power BI and SQL '});
  });
  assert.equal(result,'Power BI and SQL');
  await assert.rejects(transcribeApprovedFile(new File(['fixture'],'record.pdf')),/approved audio/);
});
