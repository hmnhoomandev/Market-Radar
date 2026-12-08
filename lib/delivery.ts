import { database } from './db';
import { digestPreview, type Digest } from './digests';
import { publishedPostings } from './records';
import { many, url } from './analytics';

const date = (value: Date) => value.toISOString().slice(0,10);
const shift = (value: Date, days: number) => new Date(value.getTime() + days * 86_400_000);

export function digestWindow(at: Date, timezone: string, frequency: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map(({ type, value }) => [type,value]));
  const today = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const boundary = frequency === 'monthly' ? new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1)) : shift(today,-((today.getUTCDay() + 6) % 7));
  const start = frequency === 'monthly' ? new Date(Date.UTC(boundary.getUTCFullYear(),boundary.getUTCMonth() - 1,1)) : shift(boundary,-7);
  return { from: date(start), to: date(shift(boundary,-1)), key: `${frequency}:${date(boundary)}` };
}

type Payload = { from: string; to: string[]; subject: string; text: string };
type Delivery = { status: string; payload: Payload | null; created_at: Date };
const provider = () => {
  const { RESEND_API_KEY, DIGEST_FROM, DIGEST_APPROVED_RECIPIENT, DIGEST_BASE_URL } = process.env;
  return RESEND_API_KEY && DIGEST_FROM && DIGEST_APPROVED_RECIPIENT && DIGEST_BASE_URL
    ? { key: RESEND_API_KEY, from: DIGEST_FROM, recipient: DIGEST_APPROVED_RECIPIENT, base: new URL(DIGEST_BASE_URL) } : null;
};

export async function scheduleDigests(at = new Date(), localOnly = false) {
  const email = localOnly ? null : provider();
  const db = await database();
  const rows = await publishedPostings('demo');
  const subscriptions = (await db.query<Digest>('SELECT * FROM radar_digests WHERE NOT paused ORDER BY id')).rows;
  for (const digest of subscriptions) {
    const period = digestWindow(at,digest.timezone,digest.frequency);
    const query = { ...digest.selection, from: period.from, to: period.to, dataset: 'demo' };
    const preview = digestPreview(rows,query);
    const topics = many(digest.selection, 'topics');
    const summary = [`Synthetic Market Radar summary · ${period.from} through ${period.to}`, `${preview.count} distinct new postings`,
      ...([['Roles', preview.roles], ['Skills', preview.skills], ['Sources', preview.sources]] as const).filter(([topic]) => topics.includes(topic)).map(([topic, groups]) => `${topic} · ${groups.map(([name,count]) => `${name} (${count})`).join(', ') || 'No matches'}`),
      email ? new URL(url('/roles',query),email.base).href : ''];
    const payload = email ? { from: email.from, to: [email.recipient], subject: `Market Radar demo · ${digest.label}`, text: summary.join('\n\n') } : null;
    await db.query('INSERT INTO radar_deliveries(digest_id,period,status,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [digest.id,period.key,payload ? 'Pending' : 'Local scheduled preview',payload ? JSON.stringify(payload) : null]);
    if (!email) continue;
    const delivery = (await db.query<Delivery>('SELECT status,payload,created_at FROM radar_deliveries WHERE digest_id=$1 AND period=$2', [digest.id,period.key])).rows[0];
    if (delivery.status !== 'Pending' || !delivery.payload || delivery.payload.to[0] !== email.recipient) continue;
    if (at.getTime() - new Date(delivery.created_at).getTime() > 20 * 60 * 60 * 1000) {
      await db.query("UPDATE radar_deliveries SET status='Review delivery' WHERE digest_id=$1 AND period=$2 AND status='Pending'", [digest.id,period.key]);
      continue;
    }
    const active = (await db.query<{ active: boolean }>('SELECT NOT paused AS active FROM radar_digests WHERE id=$1', [digest.id])).rows[0]?.active;
    if (!active) continue;
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + email.key, 'Content-Type': 'application/json', 'Idempotency-Key': `radar/${digest.id}/${period.key}` },
        body: JSON.stringify(delivery.payload), redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) {
        const result = await response.json() as { id: string };
        await db.query("UPDATE radar_deliveries SET status='Accepted by provider',provider_id=$3 WHERE digest_id=$1 AND period=$2", [digest.id,period.key,result.id]);
      } else if (response.status >= 400 && response.status < 500 && ![409,429].includes(response.status)) {
        await db.query("UPDATE radar_deliveries SET status='Provider rejected' WHERE digest_id=$1 AND period=$2 AND status='Pending'", [digest.id,period.key]);
      }
    } catch {
      // The same key and frozen payload are reused within the provider's retry window.
    }
  }
}
