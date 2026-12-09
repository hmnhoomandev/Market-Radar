import { cleanDatabase } from './db';
import type { ImportRow } from './imports';
import type { Posting } from './market';
import type { Source } from './records';

export async function saveCleanRun(id: string, source: Source, rows: ImportRow[]) {
  const candidates = rows.flatMap(({ posting, fingerprint, reference },ordinal) => posting && fingerprint
    ? [{ posting: { ...posting, source: source.label }, fingerprint, reference, ordinal }] : []);
  if (!candidates.length) throw new Error('Import must contain at least one valid candidate.');
  const db = await cleanDatabase();
  await db.transaction(async tx => {
    await tx.query('INSERT INTO radar_clean_runs(id,dataset,source_id,row_count) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET row_count=excluded.row_count', [id,source.dataset,source.id,candidates.length]);
    await tx.query('DELETE FROM radar_clean_candidates WHERE run_id=$1', [id]);
    await tx.query(`INSERT INTO radar_clean_candidates(run_id,reference,fingerprint,title,role,employer,posted_on,candidate,ordinal)
      SELECT $1, row.reference, row.fingerprint, row.posting->>'title', row.posting->>'role',
        row.posting->>'employer', (row.posting->>'date')::date, row.posting,row.ordinal
      FROM jsonb_to_recordset($2::jsonb) AS row(reference text,fingerprint text,posting jsonb,ordinal integer)`, [id,JSON.stringify(candidates)]);
  });
}

export async function readCleanRun(id: string) {
  const db = await cleanDatabase();
  const [{ rows: counts }, { rows: candidates }, { rows: distinct }] = await Promise.all([
    db.query<{ row_count: number }>('SELECT row_count FROM radar_clean_runs WHERE id=$1', [id]),
    db.query<{ reference: string; candidate: Posting }>('SELECT reference,candidate FROM radar_clean_candidates WHERE run_id=$1 ORDER BY ordinal,reference LIMIT 50', [id]),
    db.query<{ count: number }>("SELECT count(DISTINCT candidate->>'id')::integer AS count FROM radar_clean_candidates WHERE run_id=$1",[id]),
  ]);
  return { count: counts[0]?.row_count ?? 0, distinct: distinct[0]?.count ?? 0, candidates };
}

export async function exportCleanRun(id: string) {
  const db = await cleanDatabase();
  const result = await db.query<{ candidate: Posting; references: string[] }>(
    `SELECT (array_agg(candidate ORDER BY ordinal, reference))[1] AS candidate,array_agg(reference ORDER BY ordinal, reference) AS references
      FROM radar_clean_candidates WHERE run_id=$1 GROUP BY candidate->>'id' ORDER BY min(ordinal),min(reference)`, [id]);
  return result.rows;
}

export async function cleanDataset(dataset: Source['dataset']) {
  const db = await cleanDatabase();
  const result = await db.query<{ candidate: Posting; references: string[] }>(
    `SELECT (array_agg(c.candidate ORDER BY r.created_at DESC,c.ordinal,c.reference))[1] AS candidate,
      array_agg(c.reference ORDER BY r.created_at DESC,c.ordinal,c.reference) AS references
      FROM radar_clean_candidates c JOIN radar_clean_runs r ON r.id=c.run_id
      WHERE r.dataset=$1 GROUP BY c.candidate->>'id' ORDER BY min(c.title)`, [dataset]);
  return result.rows;
}

export async function reviewedCleanDataset(dataset: Source['dataset']) {
  const { reviewMetadata } = await import('./records');
  const [base, metadata] = await Promise.all([cleanDataset(dataset),reviewMetadata(dataset)]);
  const editorState = new Map(metadata.map(row => [row.id,row]));
  return base.flatMap(row => {
    const record = editorState.get(row.candidate.id);
    return record ? [{ ...row, candidate: {...row.candidate,...record.correction}, status:record.status }] : [];
  });
}
