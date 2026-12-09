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
  const { RESEND_API_KEY, DIGEST_FROM, DIGEST_APPROVED_RECIPIENT, DIGEST_APPROVED_RECIPIENTS, DIGEST_BASE_URL } = process.env;
  const approved = new Set((DIGEST_APPROVED_RECIPIENTS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean));
  const fallback = DIGEST_APPROVED_RECIPIENT?.trim().toLowerCase();
  if (fallback) approved.add(fallback);
  return RESEND_API_KEY && DIGEST_FROM && approved.size && DIGEST_BASE_URL
    ? { key: RESEND_API_KEY, from: DIGEST_FROM, approved, fallback, base: new URL(DIGEST_BASE_URL) } : null;
};

export async function scheduleDigests(at = new Date(), localOnly = false) {
  const email = localOnly ? null : provider();
  const db = await database();
  const datasets = { demo: await publishedPostings('demo'), real: [] as Awaited<ReturnType<typeof publishedPostings>> };
  if (process.env.DIGEST_ALLOW_REAL === '1') datasets.real = await publishedPostings('real');
  const subscriptions = (await db.query<Digest & { recipient: string | null }>(`SELECT d.*,s.email AS recipient
    FROM radar_digests d LEFT JOIN radar_staff s ON s.id=d.owner_id WHERE NOT d.paused AND (d.owner_id IS NULL OR s.enabled) ORDER BY d.id`)).rows;
  for (const digest of subscriptions) {
    const dataset = digest.owner_id && digest.selection.dataset === 'real' ? 'real' : 'demo';
    if (dataset === 'real' && process.env.DIGEST_ALLOW_REAL !== '1') continue;
    const period = digestWindow(at,digest.timezone,digest.frequency);
    if (dataset === 'real') period.key = 'real:' + period.key;
    const query = { ...digest.selection, from: period.from, to: period.to, dataset };
    const preview = digestPreview(datasets[dataset],query);
    const topics = many(digest.selection, 'topics');
    const summary = [`${dataset === 'real' ? 'Published' : 'Synthetic'} Market Radar summary · ${period.from} through ${period.to}`, `${preview.count} distinct new postings`,
      ...([['Roles', preview.roles], ['Skills', preview.skills], ['Sources', preview.sources]] as const).filter(([topic]) => topics.includes(topic)).map(([topic, groups]) => `${topic} · ${groups.map(([name,count]) => `${name} (${count})`).join(', ') || 'No matches'}`),
      email ? new URL(url('/roles',query),email.base).href : ''];
    const recipient = digest.owner_id ? digest.recipient : email?.fallback;
    const payload = email && recipient && email.approved.has(recipient) ? { from: email.from, to: [recipient], subject: `Market Radar ${dataset === 'real' ? 'market summary' : 'demo'} · ${digest.label}`, text: summary.join('\n\n') } : null;
    await db.query('INSERT INTO radar_deliveries(digest_id,period,status,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [digest.id,period.key,payload ? 'Pending' : 'Local scheduled preview',payload ? JSON.stringify(payload) : null]);
    if (!email || !payload) continue;
    const delivery = (await db.query<Delivery>('SELECT status,payload,created_at FROM radar_deliveries WHERE digest_id=$1 AND period=$2', [digest.id,period.key])).rows[0];
    if (delivery.status !== 'Pending' || !delivery.payload || delivery.payload.to[0] !== recipient) continue;
    if (at.getTime() - new Date(delivery.created_at).getTime() > 20 * 60 * 60 * 1000) {
      await db.query("UPDATE radar_deliveries SET status='Review delivery' WHERE digest_id=$1 AND period=$2 AND status='Pending'", [digest.id,period.key]);
      continue;
    }
    const active = (await db.query<{ active: boolean }>(`SELECT NOT d.paused AND (d.owner_id IS NULL OR s.enabled) AND (coalesce(d.selection->>'dataset','demo')=$2) AS active FROM radar_digests d LEFT JOIN radar_staff s ON s.id=d.owner_id WHERE d.id=$1`, [digest.id,dataset])).rows[0]?.active;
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
