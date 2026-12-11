// The jobs behind an AI Radar figure as grains (docs/radar-plan.md E10). The session picks the data as on every
// page, so guests get the demo data; job titles are those the job pages already show to the same visitor (E13).

import { currentDataset } from '../../../../lib/data/dataset';
import { searchQuery } from '../../../../lib/query';
import { grainData } from '../../../../lib/radar/grain-data';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  const { db } = await currentDataset();
  if (!db) return Response.json({ error: 'The data is not available right now.' }, { status: 503, headers });
  const data = await grainData(db, searchQuery(new URL(request.url).searchParams));
  if (typeof data === 'string') return Response.json({ error: data }, { status: 400, headers });
  return Response.json(data, { headers });
}
