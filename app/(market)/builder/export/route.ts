// CSV of the Builder's current question: the same filter, dimensions and dataset as the page (guests get the
// demo data, signed-in staff the real data).

import type { NextRequest } from 'next/server';
import { currentDataset } from '../../../../lib/data/dataset';
import { builderCsv, readBuilderState } from '../../../../lib/metrics/builder';
import { readFilter } from '../../../../lib/metrics/filter';
import type { Query } from '../../../../lib/query';

export async function GET(request: NextRequest) {
  const query: Query = {};
  for (const key of new Set(request.nextUrl.searchParams.keys())) query[key] = request.nextUrl.searchParams.getAll(key);
  const { kind, db } = await currentDataset();
  if (!db) return new Response('Data unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const body = await builderCsv(db, await readFilter(db, query), readBuilderState(query));
  return new Response('\uFEFF' + body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="market-radar-${kind === 'demo' ? 'demo-' : ''}builder.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
