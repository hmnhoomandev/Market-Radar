import { isEditor } from '../lib/access';
import { one, type Query } from '../lib/analytics';
import { publishedPostings } from '../lib/records';

export async function loadDataset(query: Query) {
  const editor = await isEditor();
  const mode = one(query, 'dataset') === 'real' && editor ? 'real' : 'demo';
  return { mode, rows: await publishedPostings(mode), editor };
}
