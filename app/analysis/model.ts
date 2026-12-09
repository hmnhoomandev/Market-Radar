import { staffSession } from '../../lib/access';
import { reviewedCleanDataset } from '../../lib/clean-records';
import { filterPostings, one, type Query } from '../../lib/analytics';
import { dimensions, cube, type Dimension } from '../../lib/bi';
import { publishedPostings } from '../../lib/records';
import { demo } from '../../lib/market';

export async function analysisModel(query: Query) {
  const staff = await staffSession();
  const editor = staff?.role === 'editor';
  const requested = one(query,'data');
  const dataset = requested === 'review' && editor ? 'review' : requested === 'published' && staff ? 'published' : 'demo';
  const privateReview = dataset === 'review';
  const all = privateReview ? (await reviewedCleanDataset('real')).filter(row => row.status !== 'archived').map(row => row.candidate)
    : dataset === 'published' ? await publishedPostings('real') : demo;
  const axes = [...new Set(['x','y','z'].map(key => one(query,key))
    .filter((axis): axis is Dimension => Object.hasOwn(dimensions,axis)))];
  if (!axes.length) axes.push('role','canton');
  const rows = filterPostings(all,query);
  return { staff, editor, dataset, privateReview, axes, all, rows, groups: cube(rows,axes) };
}
