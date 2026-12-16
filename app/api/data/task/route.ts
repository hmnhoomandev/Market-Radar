// How far a background task of Data Sources and Quality is (docs/guided-data-plan.md §6), asked every second by the
// waiting card. For editors only.

import { isEditor } from '../../../../lib/auth/session';
import { database, databaseEnabled } from '../../../../lib/data/db';
import { readTask } from '../../../../lib/pipeline/tasks';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  if (!databaseEnabled() || !await isEditor()) return json({ error: 'Editor access is required.' }, 403);
  const task = await readTask(await database(), new URL(request.url).searchParams.get('id') ?? '');
  return task ? json(task) : json({ error: 'Unknown task.' }, 404);
}
