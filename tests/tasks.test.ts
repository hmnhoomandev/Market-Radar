// The background tasks of the data page (docs/guided-data-plan.md §6): one of a kind at a time, progress, the end, and
// a task whose process is gone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDatabase, database } from '../lib/data/db';
import { readTask, runningTask, runTask, startTask, STALE_TASK_MS } from '../lib/pipeline/tasks';

test('a task runs once at a time, records its end, and counts as stopped when its process is gone', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'market-radar-tasks-'));
  context.after(async () => { await closeDatabase(); await rm(directory, { recursive: true, force: true }); });
  process.env.LOCAL_DATABASE = '1';
  process.env.LOCAL_DATABASE_DIR = directory;
  delete process.env.DATABASE_URL;
  const db = await database();

  const first = await startTask(db, 'ai', { total: 10, retry: '/again' });
  assert.equal(first.expectedSeconds, 13, 'no finished task yet: the first estimate');
  await assert.rejects(startTask(db, 'ai', { total: 3, retry: '/again' }), /AI reading is already running/);
  assert.equal((await runningTask(db))?.id, first.id);

  await runTask(db, first, async progress => {
    progress(4);
    assert.equal((await readTask(db, first.id))?.done, 4);
    return '/done';
  }, () => 'unused');
  const finished = await readTask(db, first.id);
  assert.deepEqual([finished?.status, finished?.done, finished?.href], ['ok', 10, '/done']);
  assert.equal(await runningTask(db), null);

  const second = await startTask(db, 'ai', { total: 10, retry: '/again' });
  assert.ok(second.expectedSeconds < 13, 'the estimate follows the finished task');
  await runTask(db, second, async () => { throw new Error('boom'); }, error => (error as Error).message);
  const failed = await readTask(db, second.id);
  assert.deepEqual([failed?.status, failed?.error, failed?.retry], ['failed', 'boom', '/again']);

  // A row left behind by a process that is gone: nobody holds it in memory.
  await db.query("INSERT INTO radar_tasks(kind, expected_seconds, retry) VALUES ('load', 8, '/load')");
  const { rows } = await db.query<{ id: string }>("SELECT id FROM radar_tasks WHERE kind = 'load'");
  assert.equal((await readTask(db, rows[0].id))?.status, 'running');
  const later = new Date(Date.now() + STALE_TASK_MS + 1000);
  const stopped = await readTask(db, rows[0].id, later);
  assert.equal(stopped?.status, 'failed');
  assert.match(stopped!.error!, /stopped before the end/);
  assert.ok(await startTask(db, 'load', { total: null, retry: '/load' }, later), 'a new one can start');
});
