import { loadDataset } from '../data';
import { filterPostings, type Query } from '../../lib/analytics';

const cell = (value: string) => '"' + (/^[\t\r\n ]*[=+\-@]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query: Query = Object.fromEntries([...new Set(params.keys())].map(key => [key, params.getAll(key)]));
  const { mode, rows } = await loadDataset(query);
  if (params.get('dataset') === 'real' && mode !== 'real') return new Response('Editor access required.', { status: 403 });
  const lines = filterPostings(rows, query).map(row => [mode, row.id, row.title, row.role, row.employer, row.industry, row.locations.join('; '), row.seniority, row.language, row.date, row.source].map(cell).join(','));
  return new Response(['Dataset,ID,Title,Role,Employer,Industry,Cantons,Seniority,Language,First posted,Source', ...lines].join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="market-radar-${mode}.csv"`, 'Cache-Control': 'private, no-store' } });
}
