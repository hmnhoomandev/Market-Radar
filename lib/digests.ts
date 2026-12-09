import { randomUUID } from 'node:crypto';
import { database, databaseEnabled } from './db';
import { filterPostings, groups, type Query } from './analytics';
import type { Posting } from './market';

export type Digest = { id: string; label: string; timezone: string; frequency: string; selection: Query; paused: boolean; owner_id: string | null };

export async function digestList(owner: string | null = null) {
  if (!databaseEnabled()) return { digests: [] as Digest[], deliveries: [] as { digest_id: string; period: string; status: string }[] };
  const db = await database();
  const [digests, deliveries] = await Promise.all([
    db.query<Digest>('SELECT * FROM radar_digests WHERE owner_id IS NOT DISTINCT FROM $1 ORDER BY label', [owner]),
    db.query<{ digest_id: string; period: string; status: string }>('SELECT d.digest_id,d.period,d.status FROM radar_deliveries d JOIN radar_digests h ON h.id=d.digest_id WHERE h.owner_id IS NOT DISTINCT FROM $1 ORDER BY d.created_at DESC LIMIT 30', [owner]),
  ]);
  return { digests: digests.rows, deliveries: deliveries.rows };
}

export function digestPreview(rows: Posting[], selection: Query) {
  const matches = filterPostings(rows, selection);
  return { count: matches.length, roles: groups(matches, row => [row.role]).slice(0, 5), skills: groups(matches, row => row.skills.filter(skill => skill.use === 'Required').map(skill => skill.name)).slice(0, 5), sources: groups(matches, row => [row.source]) };
}

export async function digestChange(form: FormData, owner: string | null = null) {
  const db = await database();
  const get = (key: string) => String(form.get(key) ?? '').trim();
  const id = get('id') || randomUUID();
  const action = get('action');
  if (action === 'pause' || action === 'resume') {
    await db.query('UPDATE radar_digests SET paused=$2 WHERE id=$1 AND owner_id IS NOT DISTINCT FROM $3', [id,action === 'pause',owner]);
    return id;
  }
  if (action === 'test') {
    const period = 'local-test:' + new Date().toISOString().slice(0,10);
    await db.query(`INSERT INTO radar_deliveries(digest_id,period,status) SELECT id,$2,'Local preview generated' FROM radar_digests WHERE id=$1 AND owner_id IS NOT DISTINCT FROM $3
      ON CONFLICT(digest_id,period) DO NOTHING`, [id,period,owner]);
    return id;
  }
  const timezone = get('timezone');
  new Intl.DateTimeFormat('en', { timeZone: timezone });
  const label = get('label');
  if (!label || label.length > 100 || !['weekly','monthly'].includes(get('frequency'))) throw new Error('Invalid digest settings.');
  const selection = { dataset: get('dataset') === 'real' && owner ? 'real' : 'demo', role: get('role'), skill: get('skill'), source: get('source'), topics: form.getAll('topics').map(String) };
  await db.query(`INSERT INTO radar_digests(id,label,timezone,frequency,selection,owner_id) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,timezone=excluded.timezone,frequency=excluded.frequency,selection=excluded.selection WHERE radar_digests.owner_id IS NOT DISTINCT FROM $6`, [id,label,timezone,get('frequency'),JSON.stringify(selection),owner]);
  return id;
}
