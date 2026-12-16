import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { closeDatabase, database } from '../lib/data/db';
import { openGuest } from '../lib/data/dataset';
import { reportDue, reportWindow, swissDay, isFrequency, type Frequency } from '../lib/metrics/pulse-calendar';
import { defaultPulse, emailPattern, monitorSettings } from '../lib/monitor-settings';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import { briefMetric } from '../lib/metrics/brief';
import { pulseMessage, type EmailSection } from '../lib/metrics/pulse-message';
import { pulseMetric } from '../lib/metrics/pulse';
import { policyHighlights } from '../lib/policy/news';

type Payload = { from: string; to: string[]; subject: string; text: string; html?: string };
type Receipt = { id: string; created: number; accepted: boolean; payload: Payload | null };

const env = process.env;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preview = process.argv.includes('--preview');
const test = process.argv.includes('--test');

async function report(edition: Frequency, real: boolean, base: URL, day: string, sections?: EmailSection[]) {
  const { kind, db } = real ? { kind: 'real' as const, db: await database() } : await openGuest();
  if (!db) throw new Error('Public data unavailable.');
  const query = Object.fromEntries(new URLSearchParams(env.PULSE_FILTERS || ''));
  const filter = Object.keys(query).length ? await readFilter(db, query) : emptyFilter();
  if (filter.dropped.length) throw new Error('Configured Pulse filters were rejected.');
  const pulse = await pulseMetric(db, filter, edition, day);
  const { start, end } = reportWindow(edition, day);
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  const headlines = policyHighlights(days, 3, undefined, end);
  const detail = new URL('/brief', base);
  detail.search = new URLSearchParams({ ...query, edition, asOf: day }).toString();
  const coaching = !sections || sections.includes('coaching') ? await briefMetric(db, filter) : undefined;
  return pulseMessage({ kind, pulse, headlines, coaching, sections, href: detail.href });
}

async function sendQueued(pool: Pool, receipt: Receipt, apiKey: string) {
  if (receipt.accepted) return;
  if (!receipt.payload || Date.now() - receipt.created >= 23 * 3_600_000) {
    throw new Error('Unresolved delivery requires provider reconciliation before retry.');
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': receipt.id },
        body: JSON.stringify(receipt.payload),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      if (attempt === 2) throw new Error('Email provider request timed out.');
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    if (response.ok) {
      await pool.query('UPDATE market_pulse_deliveries SET accepted = true, payload = NULL WHERE id = $1', [receipt.id]);
      return;
    }
    if (attempt === 2 || (response.status < 500 && response.status !== 429 && response.status !== 409)) {
      throw new Error(`Email provider returned HTTP ${response.status}.`);
    }
    await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
  }
}

async function main() {
  const day = swissDay();
  const requested = env.PULSE_FREQUENCY ?? 'weekly';
  const testEdition = requested.split(',').map(value => value.trim()).find(isFrequency) ?? 'weekly';
  const stored = env.DATABASE_URL && env.PULSE_PAUSED !== '1' && !preview && !test
    ? await monitorSettings(await database(), 'pulse', defaultPulse) : null;
  const frequencies = stored?.frequencies ?? [...new Set(requested.split(',').map(value => value.trim()).filter(isFrequency))];
  const editions = preview || test ? [testEdition] : frequencies.filter(edition => reportDue(edition, day));
  if (!editions.length || (!preview && !test && (env.PULSE_PAUSED === '1' || stored?.paused))) {
    console.log('Market Pulse skipped by schedule or pause setting.');
    return;
  }
  const real = !test && env.PULSE_DATASET === 'staff';
  const base = new URL(env.PULSE_BASE_URL || 'https://marketradar-dun.vercel.app');
  if (real && (!env.DATABASE_URL || !env.PULSE_BASE_URL || !env.PULSE_APPROVE_STAFF_DATA ||
      env.PULSE_APPROVE_STAFF_DATA !== '1' || base.hostname === 'marketradar-dun.vercel.app')) {
    throw new Error('Staff reporting requires approved data sharing and an access-controlled staff URL.');
  }
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Expected a public or staff HTTPS report address.');
  if (preview) {
    console.log((await report(testEdition, real, base, day)).text);
    return;
  }
  const to = [...new Set(test ? [env.PULSE_TEST_RECIPIENT ?? ''] : stored?.recipients ??
    (env.PULSE_RECIPIENTS ?? '').split(','))].map(address => address.trim().toLowerCase()).filter(Boolean);
  if (!env.RESEND_API_KEY || (!test && !env.PULSE_FROM) || !env.PULSE_DELIVERY_DATABASE_URL || !to.length) {
    console.log('Market Pulse delivery is unconfigured. Use --preview to generate a report.');
    return;
  }
  if (to.some(address => !emailPattern.test(address)) || (test && to.length !== 1)) throw new Error('Check the approved recipient configuration.');

  if (to.length * editions.length > 100) throw new Error('The configured batch exceeds the 100-message free daily allowance.');
  const from = env.PULSE_FROM || 'onboarding@resend.dev';
  const pool = new Pool({ connectionString: env.PULSE_DELIVERY_DATABASE_URL, max: 2 });
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS market_pulse_deliveries (
      id text PRIMARY KEY, created bigint NOT NULL, accepted boolean NOT NULL DEFAULT false, payload jsonb
    )`);
    const failures: unknown[] = [];
    for (const edition of editions) {
      const build = await report(edition, real, base, day, stored?.sections);
      for (const address of to) {
        try {
          const id = hash([real ? 'staff' : 'demo', test ? `test-${env.GITHUB_RUN_ID || day}` : 'scheduled', edition, day, address].join('/'));
          const payload: Payload = { from, to: [address], subject: `${test ? '[Test] ' : ''}Market Pulse · ${edition} · ${day}`, ...build };
          await pool.query('INSERT INTO market_pulse_deliveries(id, created, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, Date.now(), payload]);
          const { rows: [receipt] } = await pool.query<Receipt>('SELECT id, created, accepted, payload FROM market_pulse_deliveries WHERE id = $1', [id]);
          await sendQueued(pool, receipt, env.RESEND_API_KEY);
        } catch (error) { failures.push(error); }
      }
    }
    if (failures.length) throw new Error(`${failures.length} delivery attempt(s) unresolved. Retry the workflow on the same day or reconcile with the provider.`);
    console.log(`Market Pulse accepted or already sent for ${to.length} approved recipient(s).`);
  } finally { await pool.end(); }
}

main().catch(error => {
  console.error(error instanceof Error && !error.message.includes('@') ? error.message : 'Market Pulse failed.');
  process.exitCode = 1;
}).finally(() => closeDatabase());
