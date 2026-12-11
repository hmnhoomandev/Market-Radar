import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { closeDatabase, database, demoDatabase } from '../lib/data/db';
import { ensureDemo } from '../lib/sources/demo';
import { briefMetric } from '../lib/metrics/brief';
import { emptyFilter, readFilter } from '../lib/metrics/filter';
import { pulseMessage } from '../lib/metrics/pulse-message';
import { pulseMetric, readEdition, type Edition } from '../lib/metrics/pulse';
import { policyHighlights } from '../lib/policy/news';

type Payload = { from: string; to: string[]; subject: string; text: string };
type Receipt = { id: string; created: number; accepted: boolean; payload: Payload | null };

const env = process.env;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const preview = process.argv.includes('--preview');
const test = process.argv.includes('--test');

function swissDay(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function due(edition: Edition, day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  if (edition === 'weekly') return date.getUTCDay() === 1;
  if (edition === 'ten-day') return Math.floor(date.getTime() / 86_400_000) % 10 === 0;
  if (edition === 'monthly') return date.getUTCDate() === 1;
  return true;
}

async function report(edition: Edition, real: boolean, base: URL) {
  const db = real ? await database() : await demoDatabase();
  if (!real) await ensureDemo(db);
  const query = Object.fromEntries(new URLSearchParams(env.PULSE_FILTERS || ''));
  const filter = Object.keys(query).length ? await readFilter(db, query) : emptyFilter();
  if (filter.dropped.length) throw new Error('Configured Pulse filters were rejected.');
  const pulse = await pulseMetric(db, filter, edition);
  const monthly = await briefMetric(db, filter);
  const headlines = policyHighlights(30);
  const detail = new URL('/brief', base);
  detail.search = new URLSearchParams({ ...query, edition }).toString();
  return pulseMessage({ real, pulse, monthly, headlines, href: detail.href });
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
  const day = swissDay(new Date());
  const edition = readEdition(env.PULSE_FREQUENCY);
  if (!preview && !test && (env.PULSE_PAUSED === '1' || !due(edition, day))) {
    console.log('Market Pulse skipped by schedule or pause setting.');
    return;
  }
  const real = env.PULSE_DATASET === 'staff';
  const base = new URL(env.PULSE_BASE_URL || 'https://marketradar-dun.vercel.app');
  if (real && (!env.DATABASE_URL || !env.PULSE_BASE_URL || !env.PULSE_APPROVE_STAFF_DATA ||
      env.PULSE_APPROVE_STAFF_DATA !== '1' || base.hostname === 'marketradar-dun.vercel.app')) {
    throw new Error('Staff reporting requires approved data sharing and an access-controlled staff URL.');
  }
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Expected a public or staff HTTPS report address.');
  if (preview) {
    console.log(await report(edition, real, base));
    return;
  }
  const to = [...new Set((test ? env.PULSE_TEST_RECIPIENT : env.PULSE_RECIPIENTS)?.split(',').map(address => address.trim().toLowerCase()).filter(Boolean))];
  if (!env.RESEND_API_KEY || !env.PULSE_FROM || !env.PULSE_DELIVERY_DATABASE_URL || !to.length) {
    console.log('Market Pulse delivery is unconfigured. Use --preview to generate a report.');
    return;
  }
  if (to.some(address => !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(address)) || (test && to.length !== 1)) throw new Error('Check the approved recipient configuration.');

  const pool = new Pool({ connectionString: env.PULSE_DELIVERY_DATABASE_URL, max: 2 });
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS market_pulse_deliveries (
      id text PRIMARY KEY, created bigint NOT NULL, accepted boolean NOT NULL DEFAULT false, payload jsonb
    )`);
    const build = await report(edition, real, base);
    const failures: unknown[] = [];
    for (const address of to) {
      try {
        const id = hash([real ? 'staff' : 'demo', test ? `test-${env.GITHUB_RUN_ID || day}` : edition, day, address].join('/'));
        const payload: Payload = { from: env.PULSE_FROM, to: [address], subject: `${test ? '[Test] ' : ''}Market Pulse · ${day}`, text: build };
        await pool.query('INSERT INTO market_pulse_deliveries(id, created, payload) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, Date.now(), payload]);
        const { rows: [receipt] } = await pool.query<Receipt>('SELECT id, created, accepted, payload FROM market_pulse_deliveries WHERE id = $1', [id]);
        await sendQueued(pool, receipt, env.RESEND_API_KEY);
      } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new Error(`${failures.length} delivery attempt(s) unresolved. Retry the workflow on the same day or reconcile with the provider.`);
    console.log(`Market Pulse accepted or already sent for ${to.length} approved recipient(s).`);
  } finally { await pool.end(); }
}

main().catch(error => {
  console.error(error instanceof Error && !error.message.includes('@') ? error.message : 'Market Pulse failed.');
  process.exitCode = 1;
}).finally(() => closeDatabase());
