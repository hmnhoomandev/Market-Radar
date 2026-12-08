import { randomUUID } from 'node:crypto';
import { extractPostingCandidates } from './ai-extraction';
import { storeOriginal } from './assets';
import { database, databaseEnabled } from './db';
import { extractText } from './extraction';
import { fetchStructuredFeed } from './feeds';
import { demo, type Posting } from './market';
import { fields, infer, mapRows, parseFile, type InputRow, type Mapping } from './imports';

export type Dataset = 'demo' | 'real';
export type Source = { id: string; label: string; dataset: Dataset; rights: string; mode: string; cadence: string; enabled: boolean; url: string | null; mapping: Mapping; ai_allowed: boolean };
export type ImportRun = { id: string; source_id: string; filename: string; status: string; input: InputRow[]; mapping: Mapping; asset_key: string | null; created_at: Date; published_at: Date | null; extracted_text: string | null };
export type RecordRow = { id: string; dataset: Dataset; source_id: string; imported: Posting; correction: Partial<Posting>; published: Posting | null; status: string };

export async function publishedPostings(dataset: Dataset) {
  const base = dataset === 'demo' ? demo : [];
  if (!databaseEnabled()) return base;
  const db = await database();
  const result = await db.query<{ published: Posting }>(`SELECT p.published FROM radar_postings p JOIN radar_sources s ON s.id=p.source_id
    WHERE p.dataset=$1 AND p.published IS NOT NULL AND s.enabled AND s.rights='approved'`, [dataset]);
  return [...base, ...result.rows.map(row => row.published)];
}

export async function studioData(page = 1) {
  const db = await database();
  const [sources, runs, postings, count] = await Promise.all([
    db.query<Source>('SELECT * FROM radar_sources ORDER BY label'),
    db.query<ImportRun>('SELECT id, source_id, filename, status, mapping, asset_key, created_at, published_at FROM radar_imports ORDER BY created_at DESC LIMIT 30'),
    db.query<RecordRow>("SELECT * FROM radar_postings ORDER BY (status='review') DESC,dataset,id LIMIT 100 OFFSET $1", [(page - 1) * 100]),
    db.query<{ count: string }>('SELECT COUNT(*) FROM radar_postings'),
  ]);
  return { sources: sources.rows, runs: runs.rows, postings: postings.rows, count: Number(count.rows[0].count) };
}

export async function saveSource(form: FormData) {
  const val = (key: string) => String(form.get(key) ?? '').trim();
  const label = val('label');
  if (!label || label.length > 100) throw new Error('Enter a source name up to 100 characters.');
  const id = val('id') || randomUUID();
  const dataset = val('dataset') === 'real' ? 'real' : 'demo';
  const rights = val('rights') === 'approved' ? 'approved' : 'private';
  const storedUrl = val('url') ? new URL(val('url')) : null;
  if (storedUrl && (storedUrl.protocol !== 'https:' || storedUrl.username || storedUrl.password)) throw new Error('Enter an HTTPS source URL without credentials.');
  const db = await database();
  await db.query(`INSERT INTO radar_sources(id,label,dataset,rights,mode,cadence,enabled,url,ai_allowed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(id) DO UPDATE SET label=excluded.label,rights=excluded.rights,mode=excluded.mode,cadence=excluded.cadence,enabled=excluded.enabled,url=excluded.url,ai_allowed=excluded.ai_allowed,updated_at=now()`,
    [id,label,dataset,rights,val('mode'),val('cadence'),form.has('enabled'),storedUrl?.href ?? null,form.has('aiAllowed')]);
}

function headers(rows: InputRow[]) { return [...new Set(rows.flatMap(row => Object.keys(row.cells)))]; }

export async function refreshSource(sourceId: string, jobId?: string) {
  const db = await database();
  const source = (await db.query<Source>("SELECT * FROM radar_sources WHERE id=$1 AND enabled AND mode='feed'", [sourceId])).rows[0];
  if (!source?.url) throw new Error('Select an enabled structured feed with a URL.');
  if (jobId && (await db.query('SELECT 1 FROM radar_imports WHERE id=$1', [jobId])).rows.length) return jobId;
  try {
    return await createRun(sourceId, await fetchStructuredFeed(source.url), jobId);
  } catch (error) {
    await db.query('INSERT INTO radar_imports(id,source_id,filename,status,input,mapping) VALUES($1,$2,$3,$4,$5,$6)',
      [randomUUID(),sourceId,'Structured feed refresh','Refresh failed','[]','{}']);
    throw error;
  }
}

export async function createRun(sourceId: string, file: File, scheduledRunId?: string) {
  const db = await database();
  const source = (await db.query<Source>('SELECT * FROM radar_sources WHERE id=$1 AND enabled', [sourceId])).rows[0];
  if (!source) throw new Error('Select an enabled source.');
  const id = scheduledRunId ?? randomUUID();
  const ext = file.name.toLowerCase().split('.').at(-1) || '';
  if (!['csv','tsv','xlsx','json','jsonl','pdf','docx','txt','png','jpg','jpeg','webp'].includes(ext)) throw new Error('Choose a supported source format.');
  let rows = await parseFile(file);
  let extracted = await extractText(file, ext);
  if (ext === 'txt' && !rows.length) extracted = { text: (await file.text()).slice(0,256_000), state: 'extracted for review' };
  if (extracted.text) {
    const structured = await parseFile(new File([extracted.text], 'extracted.txt'));
    rows = structured.map(row => ({ ...row, reference: 'Extracted text · ' + row.reference }));
  }
  if (rows.length > 10_000 || headers(rows).length > 160) throw new Error('Import up to 10,000 rows and 160 columns at a time.');
  const assetKey = await storeOriginal(id,file,Boolean(scheduledRunId));
  const mapping = { ...infer(headers(rows)), ...Object.fromEntries(Object.entries(source.mapping).filter(([, value]) => headers(rows).includes(value))) };
  await db.query('INSERT INTO radar_imports(id,source_id,filename,status,input,mapping,asset_key,extracted_text) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [id,sourceId,file.name.slice(0,220),rows.length ? 'mapping' : extracted.state,JSON.stringify(rows),JSON.stringify(mapping),assetKey,extracted.text || null]);
  return id;
}

export async function extractRunWithAI(id: string) {
  const db = await database();
  const run = (await db.query<ImportRun>(`SELECT i.* FROM radar_imports i JOIN radar_sources s ON s.id=i.source_id
    WHERE i.id=$1 AND i.status='extracted for review' AND s.enabled AND s.ai_allowed`, [id])).rows[0];
  if (!run?.extracted_text) throw new Error('The source does not have approved readable text for external extraction.');
  const rows = await extractPostingCandidates(run.extracted_text);
  if (!rows.length) throw new Error('The source extraction provider found no candidates with source evidence.');
  await db.query(`UPDATE radar_imports SET input=$2,mapping=$3,status='mapping' WHERE id=$1 AND status='extracted for review'
    AND EXISTS (SELECT 1 FROM radar_sources WHERE id=radar_imports.source_id AND enabled AND ai_allowed)`,
    [id,JSON.stringify(rows),JSON.stringify(infer(headers(rows)))]);
}

export async function importPreview(id: string) {
  const db = await database();
  const run = (await db.query<ImportRun>('SELECT * FROM radar_imports WHERE id=$1', [id])).rows[0];
  if (!run) return null;
  const source = (await db.query<Source>('SELECT * FROM radar_sources WHERE id=$1', [run.source_id])).rows[0];
  const candidates = mapRows(run.input, run.mapping, source.id);
  const identities = new Set<string>();
  const existing = await db.query<{ id: string; fingerprint: string; correction: Partial<Posting> }>('SELECT id,fingerprint,correction FROM radar_postings WHERE dataset=$1', [source.dataset]);
  const rows = candidates.map(row => {
    if (!row.posting || !row.fingerprint) return { ...row, state: 'Rejected' };
    const duplicate = identities.has(row.fingerprint) || identities.has(row.posting.id);
    identities.add(row.fingerprint);
    identities.add(row.posting.id);
    const known = existing.rows.find(entry => entry.id === row.posting?.id || entry.fingerprint === row.fingerprint);
    return { ...row, state: duplicate ? 'Duplicate in upload' : known ? Object.keys(known.correction).length ? 'Review correction' : 'Existing' : 'New' };
  });
  return { run, source, headers: headers(run.input), rows };
}

export async function saveMapping(id: string, form: FormData) {
  const mapping = Object.fromEntries(fields.map(field => [field, String(form.get(field) ?? '')]));
  const db = await database();
  await db.transaction(async tx => {
    const run = (await tx.query<ImportRun>(`SELECT * FROM radar_imports WHERE id=$1 AND status='mapping' FOR UPDATE`, [id])).rows[0];
    if (!run) return;
    if (Object.values(mapping).some(value => value && !headers(run.input).includes(value))) throw new Error('A mapping refers to an unknown column.');
    await tx.query('UPDATE radar_imports SET mapping=$2 WHERE id=$1', [id, JSON.stringify(mapping)]);
    if (form.has('template')) await tx.query('UPDATE radar_sources SET mapping=$2 WHERE id=$1', [run.source_id, JSON.stringify(mapping)]);
  });
}

export async function stageImport(id: string) {
  const db = await database();
  await db.transaction(async tx => {
    const run = (await tx.query<ImportRun>(`SELECT * FROM radar_imports WHERE id=$1 AND status='mapping' FOR UPDATE`, [id])).rows[0];
    if (!run) return;
    const source = (await tx.query<Source>('SELECT * FROM radar_sources WHERE id=$1 AND enabled', [run.source_id])).rows[0];
    if (!source) throw new Error('The source is disabled.');
    await tx.query('SELECT pg_advisory_xact_lock($1)', [source.dataset === 'demo' ? 601 : 602]);
    const seen = new Set<string>();
    for (const row of mapRows(run.input, run.mapping, source.id)) {
      if (!row.posting || !row.fingerprint) continue;
      const posting = { ...row.posting, source: source.label };
      const known = (await tx.query<{ id: string; source_id: string }>('SELECT id,source_id FROM radar_postings WHERE dataset=$1 AND (id=$2 OR fingerprint=$3) ORDER BY (id=$2) DESC LIMIT 1', [source.dataset, posting.id, row.fingerprint])).rows[0];
      const postingId = known?.id ?? posting.id;
      const snapshot = JSON.stringify({ ...posting, id: postingId });
      if (!seen.has(postingId)) {
        if (!known) {
          await tx.query('INSERT INTO radar_postings(dataset,id,fingerprint,source_id,imported) VALUES($1,$2,$3,$4,$5)', [source.dataset,postingId,row.fingerprint,source.id,snapshot]);
        } else if (known.source_id === source.id) {
          await tx.query(`UPDATE radar_postings SET imported=$3,status=CASE WHEN status='archived' THEN status WHEN imported=$3::jsonb THEN status ELSE 'review' END WHERE dataset=$1 AND id=$2`, [source.dataset,postingId,snapshot]);
        }
        seen.add(postingId);
      }
      await tx.query('INSERT INTO radar_observations(run_id,dataset,posting_id,reference,snapshot) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [id,source.dataset,postingId,row.reference,snapshot]);
    }
    await tx.query(`UPDATE radar_imports SET status='staged' WHERE id=$1`, [id]);
  });
}

export async function changeRecord(dataset: Dataset, id: string, action: string, form: FormData) {
  const db = await database();
  await db.transaction(async tx => {
    const row = (await tx.query<RecordRow>('SELECT * FROM radar_postings WHERE dataset=$1 AND id=$2 FOR UPDATE', [dataset,id])).rows[0];
    if (!row) return;
    let correction = row.correction;
    let published = row.published;
    let status = row.status;
    if (action === 'edit') {
      correction = { ...correction };
      for (const field of ['title','role','industry','experience','qualification'] as const) {
        const value = String(form.get(field) ?? '').trim();
        if (value !== (row.imported[field] ?? '')) correction[field] = value;
        else delete correction[field];
      }
      if (!correction.title && !row.imported.title) throw new Error('A title is required.');
      if (correction.title === '' || correction.role === '') throw new Error('Title and role cannot be empty.');
      status = row.status === 'archived' ? 'archived' : 'review';
    } else if (action === 'publish') {
      const source = (await tx.query<Source>('SELECT * FROM radar_sources WHERE id=$1', [row.source_id])).rows[0];
      if (status === 'archived' || source.rights !== 'approved' || !source.enabled) throw new Error('Publishing requires an enabled source with approval and a restored record.');
      published = { ...row.imported, ...correction };
      status = 'published';
    } else if (action === 'archive') {
      published = null;
      status = 'archived';
    } else if (action === 'restore' && status === 'archived') {
      status = 'review';
    } else { return; }
    await tx.query('UPDATE radar_postings SET correction=$3,published=$4,status=$5 WHERE dataset=$1 AND id=$2', [dataset,id,JSON.stringify(correction),published ? JSON.stringify(published) : null,status]);
    await tx.query('INSERT INTO radar_revisions(dataset,posting_id,action,snapshot) VALUES($1,$2,$3,$4)', [dataset,id,action,JSON.stringify({ ...row.imported, ...correction })]);
  });
}
