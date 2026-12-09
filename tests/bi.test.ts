import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cube } from '../lib/bi';
import { demo } from '../lib/market';

test('three-dimensional groups count each posting once per canton and skill', () => {
  const row = { ...demo[0], locations: ['VD','VD','GE'], skills: [{name:'Excel',use:'Required' as const},{name:'Excel',use:'Mentioned' as const}] };
  assert.deepEqual(cube([row,row],['canton','skill','role']),[
    { labels: ['GE','Excel',row.role], count: 1 },
    { labels: ['VD','Excel',row.role], count: 1 },
  ]);
});
