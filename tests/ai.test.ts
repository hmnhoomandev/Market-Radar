import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPostingCandidates } from '../lib/ai-extraction';

test('extraction sends structured input and drops unsupported claims', async context => {
  process.env.RADAR_OPENAI_API_KEY = 'mock-key-not-real';
  process.env.RADAR_OPENAI_MODEL = 'mock-model';
  context.after(() => { delete process.env.RADAR_OPENAI_API_KEY; delete process.env.RADAR_OPENAI_MODEL; });
  const source = 'We are hiring a Financial Controller. Posting date 2026-11-30.';
  const transport: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false);
    assert.equal(body.input, source);
    assert.equal(body.text.format.strict, true);
    const records = [{ title: 'Financial Controller', reference: 'Financial Controller' }, { title: 'Made up', reference: 'Invented quote' }];
    return Response.json({ status:'completed',output:[{ content:[{ type:'output_text',text:JSON.stringify({records}) }] }] });
  };
  const rows = await extractPostingCandidates(source,transport);
  assert.equal(rows.length,1);
  assert.equal(rows[0].cells.title,'Financial Controller');
  assert.match(rows[0].reference,/Source text offset/);
});
