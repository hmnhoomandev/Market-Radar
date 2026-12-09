import { readOriginal } from '../../../lib/assets';
import { isEditor } from '../../../lib/access';
import { exportCleanRun } from '../../../lib/clean-records';
import { importPreview } from '../../../lib/records';

export async function GET(request: Request) {
  if (!await isEditor()) return new Response('Editor access required.', { status: 403 });
  const query = new URL(request.url).searchParams;
  const id = query.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const preview = await importPreview(id);
  if (!preview || !preview.run.asset_key) return new Response('Not found', { status: 404 });
  const errors = query.get('format') === 'errors';
  const clean = query.get('format') === 'clean';
  if (clean && preview.run.status !== 'staged') return new Response('Clean data is unavailable.', { status: 404 });
  const body = errors ? JSON.stringify(preview.rows.filter(row => row.error).map(({ reference, error }) => ({ reference, error })), null, 2) : clean ? JSON.stringify(await exportCleanRun(id)) : await readOriginal(preview.run.asset_key,id);
  if (!body) return new Response('Original is unavailable.', { status: 404 });
  const filename = errors ? 'validation-errors.json' : clean ? 'clean-candidates.json' : preview.run.filename.replace(/[^a-zA-Z0-9_.-]/g, '_');
  return new Response(body, { headers: { 'Content-Type': errors || clean ? 'application/json' : 'application/octet-stream', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
