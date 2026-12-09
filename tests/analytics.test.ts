import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterPostings, groups, url } from '../lib/analytics';
import { demo } from '../lib/market';

test('both discovery paths preserve combined filters', () => {
  const marketing = filterPostings(demo, { skill: ['Excel','Power BI'], match: 'all' });
  assert.ok(marketing.some(row => row.role === 'Marketing Operations Specialist'));
  assert.ok(marketing.every(row => row.skills.some(skill => skill.name === 'Excel') && row.skills.some(skill => skill.name === 'Power BI')));
  const developers = filterPostings(demo, { role: 'AI Engineer', skill: 'Python', use: 'Required' });
  assert.ok(developers.length > 0);
  assert.equal(url('/posting', { skill: ['Excel','Power BI'] }, { id: 'demo-1' }), '/posting?skill=Excel&skill=Power+BI&id=demo-1');
});

test('monthly totals count postings nationally while canton groups can overlap', () => {
  const november = filterPostings(demo, { from: '2026-11-01', to: '2026-11-30' });
  assert.ok(november.length > 0 && november.length < demo.length);
  assert.ok(groups(demo, row => row.locations.length ? row.locations : ['Unknown']).reduce((sum, [, count]) => sum + count, 0) > demo.length);
  const snapshot = filterPostings(demo, { active: '2026-11-30' });
  assert.ok(snapshot.length < demo.length);
  assert.ok(snapshot.every(row => !row.closed || row.closed > '2026-11-30'));
});

test('invalid reporting dates do not silently suppress valid postings', () => {
  assert.equal(filterPostings(demo, { active:'2026-02-31', from:'xx' }).length, demo.length);
  const snapshot = filterPostings(demo, { active:'2026-08-12', from:'2026-11-01' });
  assert.ok(snapshot.length > 0);
  assert.ok(snapshot.every(row => row.date <= '2026-08-12'));
});
