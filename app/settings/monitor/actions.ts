'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { saveMonitorSettings, emailPattern } from '../../../lib/monitor-settings';
import { isFrequency } from '../../../lib/metrics/pulse-calendar';
import { buildTestMessage, deliverTest, testTransport } from '../../../lib/pulse-delivery';

const path = '/settings/monitor';
const tokens = (value: FormDataEntryValue | null) => [...new Set(String(value ?? '').slice(0, 2000)
  .split(/[,\n]+/).map(word => word.trim()).filter(Boolean))].slice(0, 40);

export async function savePulse(form: FormData) {
  await requireEditor();
  const frequencies = [...new Set(form.getAll('frequency').map(String).filter(isFrequency))];
  const recipients = [...new Set(tokens(form.get('recipients')).map(address => address.toLowerCase()))];
  if (!frequencies.length || recipients.length > 30 || recipients.some(address => address.length > 254 || !emailPattern.test(address))) redirect(path + '?status=invalid');
  await saveMonitorSettings(await database(), 'pulse', { frequencies, recipients, paused: form.get('enabled') !== 'on' });
  redirect(path + '?status=saved');
}

export async function savePolicy(form: FormData) {
  await requireEditor();
  await saveMonitorSettings(await database(), 'policy', {
    include: tokens(form.get('include')), exclude: tokens(form.get('exclude')), priority: tokens(form.get('priority')),
  });
  redirect(path + '?status=rules#policy-rules');
}

export async function sendPulseTest(form: FormData) {
  await requireEditor();
  const to = String(form.get('to') ?? '').trim().toLowerCase();
  const frequency = String(form.get('frequency') ?? '');
  const transport = testTransport();
  if (!transport || !isFrequency(frequency) || to.length > 254 || !emailPattern.test(to)) redirect(path + '?status=invalid-test');
  if (transport === 'resend' && to !== process.env.PULSE_TEST_RECIPIENT?.trim().toLowerCase()) redirect(path + '?status=not-approved');
  const db = await database();
  const subject = `[Test] Market Pulse · ${frequency}`;
  const claim = (await db.query<{ id: string }>(`INSERT INTO radar_pulse_receipts
    (id, minute_bucket, recipient, subject, transport, status) VALUES ($1, $2, $3, $4, $5, 'queued')
    ON CONFLICT (minute_bucket, recipient, subject) DO NOTHING RETURNING id`,
    [randomUUID(), Math.floor(Date.now() / 60_000), to, subject, transport])).rows[0]?.id;
  if (!claim) redirect(path + '?status=recent');
  let success = false;
  try {
    const providerId = await deliverTest(transport, to, subject, await buildTestMessage(frequency), claim);
    await db.query("UPDATE radar_pulse_receipts SET status = 'accepted', provider_id = $2 WHERE id = $1", [claim, providerId]);
    success = true;
  } catch {
    await db.query("UPDATE radar_pulse_receipts SET status = 'failed' WHERE id = $1", [claim]);
  }
  redirect(path + (success ? '?status=sent' : '?status=failed'));
}
