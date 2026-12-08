import { staffRole } from '../lib/access';
import { one, type Query } from '../lib/analytics';
import { publishedPostings } from '../lib/records';

export async function loadDataset(query: Query) {
  const role = await staffRole();
  const mode = one(query, 'dataset') === 'real' && role ? 'real' : 'demo';
  return { mode, rows: await publishedPostings(mode), editor: role === 'editor' };
}
