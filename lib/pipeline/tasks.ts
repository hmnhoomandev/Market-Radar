// Long work of Data Sources and Quality (docs/guided-data-plan.md §6): it runs after the click has been answered, and
// its progress is kept in radar_tasks for the page to ask about. The running tasks are also held in memory, so that the
// page gets an answer while a load holds the database in one long transaction. A running row that no process has
// touched for a while counts as stopped.

import type { Connection } from '../data/db';

export type TaskKind = 'fetch' | 'load' | 'ai';
export type TaskView = {
  id: string; kind: TaskKind; status: 'running' | 'ok' | 'failed'; done: number; total: number | null;
  /** Milliseconds since 1970. */
  startedAt: number;
  expectedSeconds: number;
  href: string | null; retry: string; error: string | null;
};

export const STALE_TASK_MS = 60_000;
const HEARTBEAT_MS = 10_000;
/** Seconds for one unit (a request, a text) or for the whole task, until there is a finished one of the kind. */
const FIRST_ESTIMATE: Record<TaskKind, number> = { fetch: 2.4, load: 8, ai: 1.3 };

export const TASK_LABELS: Record<TaskKind, string> = { fetch: 'The download', load: 'The load', ai: 'AI reading' };

const shared = globalThis as typeof globalThis & { radarTasks?: Map<string, TaskView> };
const live = shared.radarTasks ??= new Map<string, TaskView>();

type Row = {
  id: string; kind: TaskKind; status: TaskView['status']; done: number; total: number | null; expected_seconds: number;
  started_at: Date; updated_at: Date; href: string | null; retry: string; error: string | null;
};
const view = (row: Row): TaskView => ({
  id: row.id, kind: row.kind, status: row.status, done: row.done, total: row.total, startedAt: new Date(row.started_at).getTime(),
  expectedSeconds: row.expected_seconds, href: row.href, retry: row.retry, error: row.error,
});

const STOPPED = 'It stopped before the end, for example because the server was restarted. What was saved so far is kept.';

/** Marks running tasks as failed that nobody has touched: their process is gone. */
async function closeStale(db: Connection, now: Date) {
  await db.query(
    `UPDATE radar_tasks SET status = 'failed', error = $1, finished_at = now()
     WHERE status = 'running' AND updated_at < $2 AND NOT (id::text = ANY($3::text[]))`,
    [STOPPED, new Date(now.getTime() - STALE_TASK_MS).toISOString(), [...live.keys()]]);
}

async function expected(db: Connection, kind: TaskKind, total: number | null) {
  const { rows } = await db.query<{ each: number | null }>(
    `SELECT avg(extract(epoch FROM finished_at - started_at) / CASE WHEN total IS NULL THEN 1 ELSE greatest(total, 1) END)::float AS each
     FROM (SELECT * FROM radar_tasks WHERE kind = $1 AND status = 'ok' AND (total IS NULL) = $2 ORDER BY finished_at DESC LIMIT 5) t`,
    [kind, total === null]);
  return (rows[0].each ?? FIRST_ESTIMATE[kind]) * (total === null ? 1 : total);
}

/** Records a task as started, or refuses when one of its kind is running. */
export async function startTask(db: Connection, kind: TaskKind, options: { total: number | null; retry: string }, now: Date = new Date()) {
  await closeStale(db, now);
  const { rows } = await db.query<Row>(
    `INSERT INTO radar_tasks(kind, total, expected_seconds, retry) VALUES ($1, $2, $3, $4)
     ON CONFLICT (kind) WHERE status = 'running' DO NOTHING RETURNING *`,
    [kind, options.total, await expected(db, kind, options.total), options.retry]);
  if (!rows[0]) throw new Error(`${TASK_LABELS[kind]} is already running.`);
  const task = view(rows[0]);
  live.set(task.id, task);
  return task;
}

export type Progress = (done: number, total?: number) => void;

/** Does the work of a started task and records how it ended. `work` answers with the page to go to. */
export async function runTask(db: Connection, task: TaskView, work: (progress: Progress) => Promise<string>, failure: (error: unknown) => string) {
  // Writes are not awaited: inside a transaction of the embedded database an awaited write would wait for itself.
  const touch = () => void db.query("UPDATE radar_tasks SET done = $2, total = $3, updated_at = now() WHERE id = $1 AND status = 'running'",
    [task.id, task.done, task.total]).catch(() => undefined);
  const progress: Progress = (done, total) => {
    task.done = done;
    if (total !== undefined) task.total = total;
    touch();
  };
  const heartbeat = setInterval(touch, HEARTBEAT_MS);
  try {
    task.href = await work(progress);
    task.status = 'ok';
    if (task.total !== null) task.done = task.total;
  } catch (error) {
    task.status = 'failed';
    task.error = failure(error);
  } finally {
    clearInterval(heartbeat);
    await db.query('UPDATE radar_tasks SET status = $2, done = $3, total = $4, href = $5, error = $6, updated_at = now(), finished_at = now() WHERE id = $1',
      [task.id, task.status, task.done, task.total, task.href, task.error]);
    live.delete(task.id);
  }
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function readTask(db: Connection, id: string, now: Date = new Date()): Promise<TaskView | null> {
  const running = live.get(id);
  if (running) return running;
  if (!uuid.test(id)) return null;
  await closeStale(db, now);
  const { rows } = await db.query<Row>('SELECT * FROM radar_tasks WHERE id = $1', [id]);
  return rows[0] ? view(rows[0]) : null;
}

/** The task that is running, the oldest first, if any. */
export async function runningTask(db: Connection, now: Date = new Date()): Promise<TaskView | null> {
  const [first] = live.values();
  if (first) return first;
  await closeStale(db, now);
  const { rows } = await db.query<Row>("SELECT * FROM radar_tasks WHERE status = 'running' ORDER BY started_at LIMIT 1");
  return rows[0] ? view(rows[0]) : null;
}
