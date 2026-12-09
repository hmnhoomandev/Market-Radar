import { analysisModel } from '../model';
import { dimensions } from '../../../lib/bi';
import type { Query } from '../../../lib/analytics';

const csv = (value: string) => '"' + (/^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"','""') + '"';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Query = Object.fromEntries(Array.from(new Set(params.keys()),key=>[key,params.getAll(key)]));
  const { axes, dataset, groups } = await analysisModel(query);
  if (['review','published'].includes(params.get('data') ?? '') && dataset !== params.get('data')) return new Response('Staff access required.',{status:403});
  const output = [['Dataset',...axes.map(axis=>dimensions[axis]),'Distinct postings'],...groups.map(group=>[dataset === 'review' ? 'Private review' : dataset === 'published' ? 'Published staff data' : 'Synthetic',...group.labels,String(group.count)])];
  return new Response(output.map(row=>row.map(csv).join(',')).join('\r\n'),{headers:{
    'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="market-analysis.csv"','Cache-Control':'private, no-store',
  }});
}
