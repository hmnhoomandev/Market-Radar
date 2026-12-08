import { randomUUID } from 'node:crypto';
import { database, databaseEnabled } from './db';

export type Editorial = {
  title: string; geography: string; reference: string; period: string; explanation: string;
  population: string; unit: string; value: string;
};
export type EditorialRow = { id: string; category: 'statistic' | 'regulation'; draft: Editorial; published: Editorial | null; status: string };

export async function editorialRows(editor: boolean) {
  if (!databaseEnabled()) return [];
  const db = await database();
  const sql = editor ? 'SELECT * FROM radar_policy ORDER BY updated_at DESC' : 'SELECT id,category,published,status FROM radar_policy WHERE published IS NOT NULL ORDER BY updated_at DESC';
  return (await db.query<EditorialRow>(sql)).rows;
}

export async function editorialChange(form: FormData) {
  const db = await database();
  const get = (name: string) => String(form.get(name) ?? '').trim();
  const id = get('id') || randomUUID();
  const action = get('action');
  if (action === 'archive') {
    await db.query(`UPDATE radar_policy SET status='archived',published=NULL,updated_at=now() WHERE id=$1`, [id]);
    return;
  }
  if (action === 'publish') {
    await db.query(`UPDATE radar_policy SET status='published',published=draft,updated_at=now() WHERE id=$1 AND status='review'`, [id]);
    return;
  }
  const category = get('category') === 'statistic' ? 'statistic' : 'regulation';
  const draft = { title: get('title'), geography: get('geography'), reference: get('reference'), period: get('period'), explanation: get('explanation'), population: get('population'), unit: get('unit'), value: get('value') };
  if (!draft.title || !draft.geography || !draft.period || !draft.explanation) throw new Error('Enter a title, geography, reference period and explanation.');
  const link = new URL(draft.reference);
  if (link.protocol !== 'https:' || link.username || link.password || !['admin.ch','bfs.admin.ch','sem.admin.ch','fedlex.admin.ch','ch.ch','www.ch.ch'].some(domain => link.hostname === domain || link.hostname.endsWith('.' + domain))) throw new Error('An official Swiss federal HTTPS reference is required.');
  if (category === 'statistic') {
    if (!draft.population || !draft.unit || !draft.value || !/^\d+(\.\d+)?$/.test(draft.value)) throw new Error('Enter a population, unit and nonnegative numeric value.');
    if (!form.has('disclosure')) throw new Error('Confirm the disclosure review for this aggregate.');
    if (draft.unit.toLowerCase() === 'people' && Number(draft.value) < 5) draft.value = 'Suppressed';
  }
  await db.query(`INSERT INTO radar_policy(id,category,draft,status) VALUES($1,$2,$3,'review') ON CONFLICT(id)
    DO UPDATE SET category=excluded.category,draft=excluded.draft,status='review',published=CASE WHEN radar_policy.category=excluded.category THEN radar_policy.published ELSE NULL END,updated_at=now()`, [id,category,JSON.stringify(draft)]);
}

const officialStarters: { id: string; category: EditorialRow['category']; draft: Editorial }[] = [
  {
    id: 'sem-status-s-population-2025', category: 'statistic',
    draft: {
      title: 'People with protection status S', geography: 'Switzerland', period: '31 December 2025',
      reference: 'https://www.sem.admin.ch/dam/en/sd-web/Y-BlkEiqoGE6/auslaender-asylstatistik-2025.pdf#page=75',
      explanation: 'Year-end count published by the State Secretariat for Migration in its 2025 annual statistics.',
      population: 'People with temporary protection status S at year end', unit: 'people', value: '71762',
    },
  },
  {
    id: 'sem-status-s-extension-2026', category: 'regulation',
    draft: {
      title: 'Federal Council extends protection status S', geography: 'Switzerland · federal',
      period: 'Decision 19 August 2026 · extension to 4 March 2028',
      reference: 'https://www.sem.admin.ch/en/newnsb/hFEfxUQEMQFg',
      explanation: 'The Federal Council extended status S and Programme S support through 4 March 2028 and announced restrictions for some new applicants. This gives Powercoders a clearer planning horizon for support referrals and training cohorts involving current status S holders.',
      population: '', unit: '', value: '',
    },
  },
];

export async function addOfficialDrafts() {
  const db = await database();
  await db.transaction(async tx => {
    for (const item of officialStarters) {
      await tx.query("INSERT INTO radar_policy(id,category,draft,status) VALUES($1,$2,$3,'review') ON CONFLICT DO NOTHING",
        [item.id,item.category,JSON.stringify(item.draft)]);
    }
  });
}
