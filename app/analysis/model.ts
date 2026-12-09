import { isEditor } from '../../lib/access';
import { cleanDataset } from '../../lib/clean-records';
import { filterPostings, one, type Query } from '../../lib/analytics';
import { dimensions, cube, type Dimension } from '../../lib/bi';
import { demo } from '../../lib/market';

export async function analysisModel(query: Query) {
  const editor = await isEditor();
  const privateReview = one(query,'data') === 'review' && editor;
  const all = privateReview ? (await cleanDataset('real')).map(row => row.candidate) : demo;
  const axes = [...new Set(['x','y','z'].map(key => one(query,key))
    .filter((axis): axis is Dimension => Object.hasOwn(dimensions,axis)))];
  if (!axes.length) axes.push('role','canton');
  const rows = filterPostings(all,query);
  return { editor, privateReview, axes, all, rows, groups: cube(rows,axes) };
}
