import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isEditor } from '../../../lib/access';
import { importPreview } from '../../../lib/records';

export async function GET(request: Request) {
  if (!await isEditor()) return new Response('Editor access required.', { status: 403 });
  const query = new URL(request.url).searchParams;
  const id = query.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const preview = await importPreview(id);
  if (!preview || preview.run.asset_key !== id) return new Response('Not found', { status: 404 });
  const errors = query.get('format') === 'errors';
  const body = errors ? JSON.stringify(preview.rows.filter(row => row.error).map(({ reference, error }) => ({ reference, error })), null, 2) : new Uint8Array(await readFile(resolve(process.env.PRIVATE_ASSET_DIR || '.market-radar/assets', id)));
  const filename = errors ? 'validation-errors.json' : preview.run.filename.replace(/[^a-zA-Z0-9_.-]/g, '_');
  return new Response(body, { headers: { 'Content-Type': errors ? 'application/json' : 'application/octet-stream', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
