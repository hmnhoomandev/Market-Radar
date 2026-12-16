// The jobs behind an AI Radar figure as grains (docs/radar-plan.md E10). The session picks the data as on every
// page. Titles and links of jobs go to signed-in staff only, as on the job pages.

import { currentDataset } from '../../../../lib/data/dataset';
import { searchQuery } from '../../../../lib/query';
import { grainData } from '../../../../lib/radar/grain-data';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const { db, staff } = await currentDataset();
  if (!db) return Response.json({ error: 'The data is not available right now.' }, { status: 503, headers });
  const data = await grainData(db, searchQuery(new URL(request.url).searchParams));
  if (typeof data === 'string') return Response.json({ error: data }, { status: 400, headers });
  const shown = staff ? data : { ...data, closed: true, jobs: data.jobs.map(job => ({ ...job, title: '' })) };
  return Response.json(shown, { headers });
}
