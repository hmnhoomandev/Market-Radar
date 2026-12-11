import { test } from 'node:test';
import assert from 'node:assert/strict';
import { policyNews, policySources } from '../lib/policy/news';

test('all cantons have a directory entry and direct authority reference', () => {
  const cantonSources = policySources.filter(source => source.authority);
  assert.equal(new Set(cantonSources.map(source => source.geo)).size, 26);
});

test('the policy archive excludes stale and external links and deduplicates SEM translations', () => {
  const entry = { source: 'sem', date: '2026-12-10', topic: 'rules' as const, priority: true, title: 'Test release' };
  const archive = {
    checkedAt: null, checks: {}, items: [
      { ...entry, url: 'https://www.sem.admin.ch/en/newnsb/test-release' },
      { ...entry, url: 'https://www.sem.admin.ch/fr/newnsb/test-release' },
      { ...entry, url: 'https://example.org/news' },
      { ...entry, date: '2025-12-08', url: 'https://www.sem.admin.ch/en/newnsb/old' },
    ],
  };
  const visible = policyNews('2026-12-11', 30, archive);
  assert.equal(visible.filter(item => item.title === 'Test release').length, 1);
  assert.ok(visible.every(item => item.url.startsWith('https://www.')));
});
