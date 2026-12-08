import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { database } from './db';
import { seniorities } from './market';
import type { Dataset, RecordRow } from './records';

export const batchFields = ['industry','language','seniority'] as const;
type Field = typeof batchFields[number];
type BatchRecord = Pick<RecordRow, 'id' | 'imported' | 'correction' | 'status'>;
type Batch = { id: string; dataset: Dataset; field: Field; value: string; state: 'preview' | 'applied'; records: BatchRecord[] };

export async function createBatch(form: FormData) {
  const sourceId = String(form.get('source') ?? '');
  const field = batchFields.find(item => item === form.get('field'));
  const value = String(form.get('value') ?? '').trim();
  const role = String(form.get('role') ?? '').trim();
  if (!sourceId || !field || !value || value.length > 100) throw new Error('Choose a source, field and replacement value.');
  if (field === 'seniority' && !seniorities.includes(value)) throw new Error('Choose Junior, Intermediate, Senior or Unknown for seniority.');
  const db = await database();
  const dataset = (await db.query<{ dataset: Dataset }>('SELECT dataset FROM radar_sources WHERE id=$1', [sourceId])).rows[0]?.dataset;
  if (!dataset) throw new Error('Choose an existing source.');
  const rows = await db.query<BatchRecord>(
    `SELECT id,imported,correction,status FROM radar_postings
     WHERE dataset=$1 AND source_id=$2 AND status<>'archived'
       AND ($3='' OR lower(coalesce(correction->>'role', imported->>'role'))=lower($3))
       AND coalesce(correction->>$4, imported->>$4) IS DISTINCT FROM $5
     ORDER BY id LIMIT 101`, [dataset, sourceId, role, field, value]);
  if (rows.rows.length > 100) throw new Error('Choose a specific role so the batch contains at most 100 records.');
  if (!rows.rows.length) throw new Error('Choose a source and role with records that need this change.');
  const id = randomUUID();
  await db.query('INSERT INTO radar_batch_edits(id,dataset,field,value,records) VALUES($1,$2,$3,$4,$5)', [id,dataset,field,value,JSON.stringify(rows.rows)]);
  return id;
}

export async function readBatch(id: string) {
  const db = await database();
  return (await db.query<Batch>('SELECT * FROM radar_batch_edits WHERE id=$1', [id])).rows[0];
}

export async function applyBatch(id: string) {
  const db = await database();
  await db.transaction(async tx => {
    const batch = (await tx.query<Batch>('SELECT * FROM radar_batch_edits WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!batch || batch.state === 'applied') return;
    const records: BatchRecord[] = [];
    for (const snapshot of batch.records) {
      const current = (await tx.query<BatchRecord>('SELECT id,imported,correction,status FROM radar_postings WHERE dataset=$1 AND id=$2 FOR UPDATE', [batch.dataset,snapshot.id])).rows[0];
      if (!isDeepStrictEqual(current, snapshot)) throw new Error('Choose a new preview because a record changed.');
      records.push(current);
    }
    for (const record of records) {
      const correction = { ...record.correction, [batch.field]: batch.value };
      if (record.imported[batch.field] === batch.value) delete correction[batch.field];
      await tx.query("UPDATE radar_postings SET correction=$3,status='review' WHERE dataset=$1 AND id=$2", [batch.dataset,record.id,JSON.stringify(correction)]);
      await tx.query("INSERT INTO radar_revisions(dataset,posting_id,action,snapshot) VALUES($1,$2,'batch-edit',$3)",
        [batch.dataset,record.id,JSON.stringify({ ...record.imported,...correction })]);
    }
    await tx.query("UPDATE radar_batch_edits SET state='applied' WHERE id=$1", [id]);
  });
}
