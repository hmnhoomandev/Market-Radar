import { createHash } from 'node:crypto';
import { openGuest } from './data/dataset';
import { readFilter } from './metrics/filter';
import { pulseMetric, type Edition } from './metrics/pulse';
import { briefMetric } from './metrics/brief';
import { pulseMessage, type EmailSection } from './metrics/pulse-message';
import { latestPolicySnapshot, policyHighlights } from './policy/news';
import type { Query } from './query';

export function previewDigest(html: string) {
  return createHash('sha256').update(html).digest('hex');
}

export function testTransport() {
  if (process.env.PULSE_MAILPIT === '1' && !process.env.VERCEL) return 'mailpit';
  if (process.env.RESEND_API_KEY && process.env.PULSE_TEST_RECIPIENT) return 'resend';
  return null;
}

export async function buildTestMessage(edition: Edition, query: Query, day: string, sections?: EmailSection[]) {
  const { kind, db } = await openGuest();
  if (!db) throw new Error('Public data unavailable.');
  const filter = await readFilter(db, query);
  const [pulse, archive, coaching] = await Promise.all([
    pulseMetric(db, filter, edition, day), latestPolicySnapshot(),
    !sections || sections.includes('coaching') ? briefMetric(db, filter) : undefined,
  ]);
  return pulseMessage({
    kind, pulse, coaching, sections,
    headlines: pulse ? policyHighlights(pulse.days, 3, archive, pulse.end) : policyHighlights(30, 3, archive),
  });
}

export async function deliverTest(
  transport: NonNullable<ReturnType<typeof testTransport>>,
  to: string, subject: string, message: ReturnType<typeof pulseMessage>, id: string,
) {
  const from = process.env.PULSE_FROM || 'onboarding@resend.dev';
  const allowed = (process.env.PULSE_TEST_RECIPIENT ?? '').trim().toLowerCase();
  if (transport === 'resend' && to !== allowed) throw new Error('Use the approved test address.');
  const response = transport === 'mailpit'
    ? await fetch('http://127.0.0.1:8025/api/v1/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ From: { Email: 'market-radar@example.test' }, To: [{ Email: to }], Subject: subject, Text: message.text, HTML: message.html }),
      })
    : await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `pulse-test-${id}` },
        body: JSON.stringify({ from, to: [to], subject, ...message }),
      });
  if (!response.ok) throw new Error(`Provider rejected the message (${response.status}).`);
  const result = await response.json() as { ID?: string; id?: string };
  return result.ID ?? result.id ?? null;
}
