'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { requireEditor } from '../../../lib/auth/session';
import { database } from '../../../lib/data/db';
import { saveMonitorSettings, emailPattern, monitorSettings, defaultPulse } from '../../../lib/monitor-settings';
import { isFrequency, readReportDay } from '../../../lib/metrics/pulse-calendar';
import { defaultEmailSections, isEmailSection } from '../../../lib/metrics/pulse-message';
import { readEdition } from '../../../lib/metrics/pulse';
import { searchQuery, url } from '../../../lib/query';
import { buildTestMessage, deliverTest, previewDigest, testTransport } from '../../../lib/pulse-delivery';

const path = '/settings/monitor';
const tokens = (value: FormDataEntryValue | null) => [...new Set(String(value ?? '').slice(0, 2000)
  .split(/[,\n]+/).map(word => word.trim()).filter(Boolean))].slice(0, 40);

export async function savePulse(form: FormData) {
  await requireEditor();
  const frequencies = [...new Set(form.getAll('frequency').map(String).filter(isFrequency))];
  const recipients = [...new Set(tokens(form.get('recipients')).map(address => address.toLowerCase()))];
  const sections = form.getAll('section').map(String).filter(isEmailSection);
  if (!frequencies.length || !sections.length || recipients.length > 30 || recipients.some(address => address.length > 254 || !emailPattern.test(address))) redirect(path + '?status=invalid');
  await saveMonitorSettings(await database(), 'pulse', { frequencies, recipients, sections, paused: form.get('enabled') !== 'on' });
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
  const frequency = readEdition(String(form.get('frequency') ?? ''));
  const fromPreview = form.get('fromPreview') === '1';
  const query = searchQuery(new URLSearchParams(String(form.get('view') ?? '').slice(0, 8000)));
  const previewSections = form.getAll('section').map(String).filter(isEmailSection);
  const returnPath = fromPreview ? url('/brief', { ...query, edition: frequency, demoEmail: '1', section: previewSections }) : path;
  const finish = (status: string) => redirect(returnPath + (returnPath.includes('?') ? '&' : '?') + 'status=' + status + (fromPreview ? '#email-preview' : ''));
  const transport = testTransport();
  if (!transport || to.length > 254 || !emailPattern.test(to)) return finish('invalid-test');
  if (transport === 'resend' && to !== process.env.PULSE_TEST_RECIPIENT?.trim().toLowerCase()) return finish('not-approved');
  const db = await database();
  const settings = await monitorSettings(db, 'pulse', defaultPulse);
  const sections = fromPreview ? previewSections : settings.sections ?? defaultEmailSections;
  if (!sections.length) return finish('invalid-test');
  let message;
  try {
    message = await buildTestMessage(frequency, query, readReportDay(String(form.get('day') ?? '')), sections);
  } catch {
    return finish('failed');
  }
  if (fromPreview && previewDigest(message.html) !== form.get('previewDigest')) return finish('preview-changed');
  const subject = `[Test] Market Pulse · ${frequency}`;
  const claim = (await db.query<{ id: string }>(`INSERT INTO radar_pulse_receipts
    (id, minute_bucket, recipient, subject, transport, status) VALUES ($1, $2, $3, $4, $5, 'queued')
    ON CONFLICT (minute_bucket, recipient, subject) DO NOTHING RETURNING id`,
    [randomUUID(), Math.floor(Date.now() / 60_000), to, subject, transport])).rows[0]?.id;
  if (!claim) return finish('recent');
  let success = false;
  try {
    const providerId = await deliverTest(transport, to, subject, message, claim);
    await db.query("UPDATE radar_pulse_receipts SET status = 'accepted', provider_id = $2 WHERE id = $1", [claim, providerId]);
    success = true;
  } catch {
    await db.query("UPDATE radar_pulse_receipts SET status = 'failed' WHERE id = $1", [claim]);
  }
  return finish(success ? 'sent' : 'failed');
}
