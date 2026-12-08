import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demo, families, months } from '../lib/market';

test('demo data contains a thousand distinct postings across both discovery paths', () => {
  assert.equal(new Set(demo.map(row => row.id)).size, 1000);
  for (const family of families) assert.equal(demo.filter(row => row.role === family).length, 90);
  assert.equal(demo.filter(row => !families.includes(row.role)).length, 100);
  assert.ok(demo.some(row => row.locations.length > 1));
  assert.ok(demo.some(row => !row.locations.length));
  assert.equal(months.reduce((sum, month) => sum + demo.filter(row => row.date.startsWith(month)).length, 0), 1000);
});
