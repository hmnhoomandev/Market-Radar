import { staffRole } from '../lib/access';
import { one, type Query } from '../lib/analytics';
import { demo } from '../lib/market';
import { publishedPostings } from '../lib/records';

export async function loadDataset(query: Query) {
  const role = await staffRole();
  const mode = one(query, 'dataset') === 'real' && role ? 'real' : 'demo';
  return { mode, rows: role ? await publishedPostings(mode) : demo, editor: role === 'editor' };
}
