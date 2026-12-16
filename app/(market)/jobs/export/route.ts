// CSV of every job that matches the filter, in the list's order, with the link to each original posting. For
// signed-in staff only, like the job list.

import type { NextRequest } from 'next/server';
import { csvResponse } from '../../../../lib/csv';
import { currentDataset } from '../../../../lib/data/dataset';
import { readFilter } from '../../../../lib/metrics/filter';
import { jobsCsv, readJobsState } from '../../../../lib/metrics/jobs';
import { searchQuery } from '../../../../lib/query';

export async function GET(request: NextRequest) {
  const query = searchQuery(request.nextUrl.searchParams);
  const { db, staff } = await currentDataset();
  if (!staff) return new Response('Sign in to download jobs.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  if (!db) return new Response('Data unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const body = await jobsCsv(db, await readFilter(db, query), { withUrl: true, sort: readJobsState(query).sort });
  return csvResponse(body, 'market-radar-jobs.csv');
}
