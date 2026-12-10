// Saved reports (docs/insights-plan.md I10): which addresses can be saved, names, and who may rename or delete.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, demoDatabase } from '../lib/data/db';
import { deleteReport, listReports, mayChange, renameReport, reportAddress, ReportError, saveReport } from '../lib/reports';

test('only the Overview and the Builder of this site can be saved', () => {
  assert.deepEqual(reportAddress('/?canton=ZH&entry=1'), { page: 'overview', path: '/?canton=ZH&entry=1' });
  assert.deepEqual(reportAddress('/builder?x=role&by=canton'), { page: 'builder', path: '/builder?x=role&by=canton' });
  assert.deepEqual(reportAddress('/builder#top'), { page: 'builder', path: '/builder' });
  for (const bad of ['/jobs?canton=ZH', '/reports', '//evil.example/', 'https://evil.example/', 'builder', `/?q=${'x'.repeat(2000)}`]) {
    assert.equal(reportAddress(bad), null, bad);
  }
});

test('the team shares reports; the author or an editor changes them', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-reports-'));
  context.after(async () => {
    await closeDatabase();
    await rm(directory, { recursive: true, force: true });
  });
  process.env.LOCAL_DEMO_DATABASE_DIR = join(directory, 'demo');
  const db = await demoDatabase();
  await db.query("INSERT INTO radar_staff(id, email, role, secret) VALUES ('anna', 'anna@example.org', 'viewer', 'x'), ('ben', 'ben@example.org', 'viewer', 'x')");

  const first = await saveReport(db, 'anna', '  Data jobs   in Zürich ', '/builder?x=role&canton=ZH');
  await saveReport(db, 'local', 'Overview', '/');
  await saveReport(db, 'gone', 'Old question', '/?entry=1');
  await assert.rejects(saveReport(db, 'anna', ' ', '/'), ReportError);
  await assert.rejects(saveReport(db, 'anna', 'x'.repeat(121), '/'), /at most 120/);
  await assert.rejects(saveReport(db, 'anna', 'Jobs', '/jobs'), /Only the Overview and the Builder/);

  const reports = await listReports(db);
  assert.equal(reports.length, 3);
  const annas = reports.find(report => report.id === first)!;
  assert.equal(annas.name, 'Data jobs in Zürich', 'spaces are tidied');
  assert.equal(annas.author, 'anna@example.org');
  assert.equal(reports.find(report => report.author_id === 'local')?.author, 'Local editor');
  assert.equal(reports.find(report => report.author_id === 'gone')?.author, 'former staff member');

  const anna = { id: 'anna', role: 'viewer' as const };
  const ben = { id: 'ben', role: 'viewer' as const };
  const editor = { id: 'local', role: 'editor' as const };
  assert.ok(mayChange(anna, annas) && !mayChange(ben, annas) && mayChange(editor, annas));
  await assert.rejects(renameReport(db, ben, first, 'Mine now'), /not yours/);
  await assert.rejects(deleteReport(db, ben, first), /not yours/);
  await renameReport(db, anna, first, 'Data jobs, Zürich');
  assert.equal((await listReports(db))[0].name, 'Data jobs, Zürich', 'a renamed report comes first');
  await deleteReport(db, editor, first);
  assert.equal((await listReports(db)).length, 2);
  await assert.rejects(deleteReport(db, editor, first), /already deleted/);
});
