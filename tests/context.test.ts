// People & policy (docs/insights-plan.md I11): official references, statistic rules and the review workflow.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import {
  addStarters, archiveContext, checkRecord, ContextError, listContext, missingStarters, officialReference, publishContext, saveContext, STARTERS, SUPPRESSED,
} from '../lib/context';

const rule = { title: 'A rule', geography: 'Switzerland', period: '2026', reference: 'https://www.fedlex.admin.ch/eli/cc/2007/758/en', explanation: 'Fixture only.' };
const statistic = { ...rule, title: 'A count', population: 'People in a fixture', unit: 'people', value: '1’234' };

test('only official Swiss federal HTTPS references', () => {
  for (const good of ['https://www.sem.admin.ch/en/newnsb/x', 'https://admin.ch/', 'https://www.bfs.admin.ch/a.pdf#page=3', 'https://www.ch.ch/en/']) {
    assert.ok(officialReference(good), good);
  }
  for (const bad of ['http://www.sem.admin.ch/', 'https://admin.ch.evil.example/', 'https://evil-admin.ch/', 'https://user:pw@www.admin.ch/',
    'https://www.admin.ch:8443/', 'javascript:alert(1)', 'www.admin.ch', '']) {
    assert.equal(officialReference(bad), null, bad);
  }
});

test('a record needs its fields; a statistic its number and the disclosure check', () => {
  assert.deepEqual(checkRecord('regulation', { ...rule, population: 'x', unit: 'y', value: '3' }, false),
    { ...rule, population: '', unit: '', value: '' }, 'a rule change keeps no statistic fields');
  assert.throws(() => checkRecord('regulation', { ...rule, title: ' ' }, false), ContextError);
  assert.throws(() => checkRecord('regulation', { ...rule, reference: 'https://example.org/' }, false), /official Swiss federal/);
  assert.throws(() => checkRecord('regulation', { ...rule, title: 'x'.repeat(161) }, false), /at most 160/);
  assert.equal(checkRecord('statistic', statistic, true).value, '1234', 'thousands separators are removed');
  assert.throws(() => checkRecord('statistic', statistic, false), /disclosure/);
  assert.throws(() => checkRecord('statistic', { ...statistic, value: '-3' }, true), /number of 0 or more/);
  assert.throws(() => checkRecord('statistic', { ...statistic, unit: '' }, true), /population, a unit/);
  assert.equal(checkRecord('statistic', { ...statistic, value: '4' }, true).value, SUPPRESSED, 'fewer than 5 people');
  assert.equal(checkRecord('statistic', { ...statistic, unit: 'Persons', value: '0' }, true).value, SUPPRESSED);
  assert.equal(checkRecord('statistic', { ...statistic, value: '5' }, true).value, '5');
  assert.equal(checkRecord('statistic', { ...statistic, unit: 'percent', value: '3.5' }, true).value, '3.5', 'only counts of people are suppressed');
  for (const item of STARTERS) assert.doesNotThrow(() => checkRecord(item.category, item.draft, true), item.id);
});

test('editors draft, publish and archive; staff see only what is published', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-context-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await db.query("INSERT INTO radar_staff(id, email, role, secret) VALUES ('eva', 'eva@example.org', 'editor', 'x')");
  const eva = { id: 'eva', role: 'editor' as const };
  const viewer = { id: 'vic', role: 'viewer' as const };

  await assert.rejects(saveContext(db, viewer, { category: 'regulation', input: rule, disclosure: false }), /Only editors/);
  await assert.rejects(addStarters(db, viewer), /Only editors/);
  assert.equal(await addStarters(db, eva), 2);
  assert.equal(await addStarters(db, eva), 0, 'starters are added once');
  assert.equal(missingStarters(await listContext(db, true)), 0);
  assert.equal((await listContext(db, false)).length, 0, 'drafts are not shown to staff');

  const id = await saveContext(db, eva, { category: 'statistic', input: statistic, disclosure: true });
  await assert.rejects(publishContext(db, eva, id, false), /confirm/);
  await assert.rejects(publishContext(db, viewer, id, true), /Only editors/);
  await publishContext(db, eva, id, true);
  await assert.rejects(publishContext(db, eva, id, true), /Only a draft in review/);
  let shown = await listContext(db, false);
  assert.deepEqual(shown.map(row => [row.id, row.published?.value, row.reviewer]), [[id, '1234', 'eva@example.org']]);

  // A change waits for review; the published version stays meanwhile.
  await saveContext(db, eva, { id, category: 'statistic', input: { ...statistic, value: '2000' }, disclosure: true });
  shown = await listContext(db, false);
  assert.equal(shown[0].published?.value, '1234');
  assert.equal(shown[0].status, 'review');
  await publishContext(db, eva, id, true);
  assert.equal((await listContext(db, false))[0].published?.value, '2000');

  // Changing the category takes the published version down until the change is published.
  await saveContext(db, eva, { id, category: 'regulation', input: rule, disclosure: false });
  assert.equal((await listContext(db, false)).length, 0);
  await publishContext(db, eva, id, true);

  await archiveContext(db, eva, id);
  await assert.rejects(archiveContext(db, eva, id), /already archived/);
  assert.equal((await listContext(db, false)).length, 0);
  const all = await listContext(db, true);
  assert.equal(all.length, 3);
  assert.equal(all.find(row => row.id === id)?.status, 'archived');
  await assert.rejects(saveContext(db, eva, { id: 'gone', category: 'regulation', input: rule, disclosure: false }), /deleted/);
});
