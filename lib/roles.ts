import { database, databaseEnabled } from './db';
import { families } from './market';

export async function roleCatalog() {
  const catalog = new Map(families.map(name => [name,true]));
  if (databaseEnabled()) {
    const db = await database();
    const rows = await db.query<{ name: string; enabled: boolean }>('SELECT name,enabled FROM radar_role_families ORDER BY name');
    for (const row of rows.rows) catalog.set(row.name,row.enabled);
  }
  return [...catalog].map(([name,enabled]) => ({ name, enabled }));
}

export async function saveRole(form: FormData) {
  const name = String(form.get('name') ?? '').trim();
  if (!name || name.length > 100) throw new Error('Enter a role family name up to 100 characters.');
  const db = await database();
  await db.query('INSERT INTO radar_role_families(name,enabled) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET enabled=excluded.enabled',
    [name,form.has('enabled')]);
}
