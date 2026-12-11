import { ensureDemo } from './sources/demo';
import { demoDatabase } from './data/db';
import { emptyFilter } from './metrics/filter';
import { pulseMetric } from './metrics/pulse';
import type { Frequency } from './metrics/pulse-calendar';
import { pulseMessage } from './metrics/pulse-message';
import { latestPolicySnapshot, policyHighlights } from './policy/news';

export function testTransport() {
  if (process.env.PULSE_MAILPIT === '1' && !process.env.VERCEL) return 'mailpit';
  if (process.env.RESEND_API_KEY && process.env.PULSE_TEST_RECIPIENT) return 'resend';
  return null;
}

export async function buildTestMessage(frequency: Frequency) {
  const db = await demoDatabase();
  await ensureDemo(db);
  const [pulse, archive] = await Promise.all([pulseMetric(db, emptyFilter(), frequency), latestPolicySnapshot()]);
  return pulseMessage({
    real: false, pulse,
    headlines: pulse ? policyHighlights(pulse.days, 3, archive, pulse.end) : [],
  });
}

export async function deliverTest(
  transport: NonNullable<ReturnType<typeof testTransport>>,
  to: string, subject: string, text: string, id: string,
) {
  const from = process.env.PULSE_FROM || 'onboarding@resend.dev';
  const allowed = (process.env.PULSE_TEST_RECIPIENT ?? '').trim().toLowerCase();
  if (transport === 'resend' && to !== allowed) throw new Error('Use the approved test address.');
  const response = transport === 'mailpit'
    ? await fetch('http://127.0.0.1:8025/api/v1/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ From: { Email: 'market-radar@example.test' }, To: [{ Email: to }], Subject: subject, Text: text }),
      })
    : await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `pulse-test-${id}` },
        body: JSON.stringify({ from, to: [to], subject, text }),
      });
  if (!response.ok) throw new Error(`Provider rejected the message (${response.status}).`);
  const result = await response.json() as { ID?: string; id?: string };
  return result.ID ?? result.id ?? null;
}
