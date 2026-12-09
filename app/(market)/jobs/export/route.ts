// CSV of every job that matches the filter, in the list's order. The same dataset rule as the pages: guests get
// the demo data, signed-in staff the real data and the link to each original posting.

import type { NextRequest } from 'next/server';
import { csvResponse } from '../../../../lib/csv';
import { currentDataset } from '../../../../lib/data/dataset';
import { readFilter } from '../../../../lib/metrics/filter';
import { jobsCsv, readJobsState } from '../../../../lib/metrics/jobs';
import { searchQuery } from '../../../../lib/query';

export async function GET(request: NextRequest) {
  const query = searchQuery(request.nextUrl.searchParams);
  const { kind, db, staff } = await currentDataset();
  if (!db) return new Response('Data unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const body = await jobsCsv(db, await readFilter(db, query), { withUrl: Boolean(staff), sort: readJobsState(query).sort });
  return csvResponse(body, `market-radar-${kind === 'demo' ? 'demo-' : ''}jobs.csv`);
}
