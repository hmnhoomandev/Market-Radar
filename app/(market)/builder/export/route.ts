// CSV of the Builder's current question: the same filter, dimensions and dataset as the page (guests get the
// demo data, signed-in staff the real data).

import type { NextRequest } from 'next/server';
import { csvResponse } from '../../../../lib/csv';
import { currentDataset } from '../../../../lib/data/dataset';
import { builderCsv, readBuilderState } from '../../../../lib/metrics/builder';
import { readFilter } from '../../../../lib/metrics/filter';
import { searchQuery } from '../../../../lib/query';

export async function GET(request: NextRequest) {
  const query = searchQuery(request.nextUrl.searchParams);
  const { kind, db } = await currentDataset();
  if (!db) return new Response('Data unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const body = await builderCsv(db, await readFilter(db, query), readBuilderState(query));
  return csvResponse(body, `market-radar-${kind === 'demo' ? 'demo-' : ''}builder.csv`);
}
