import { randomUUID } from 'node:crypto';
import { database } from './db';
import { digestWindow } from './delivery';
import { feedEnabled } from './feeds';
import { refreshSource } from './records';

type Job = { id: string; source_id: string; attempts: number };

export async function runFeedJobs(at = new Date(), refresh = refreshSource) {
  if (!feedEnabled()) return 0;
  const db = await database();
  const feeds = await db.query<{ id: string; cadence: string }>(
    "SELECT id,cadence FROM radar_sources WHERE enabled AND mode='feed' AND url IS NOT NULL AND cadence IN ('weekly','monthly')");
  for (const source of feeds.rows) {
    const period = digestWindow(at, 'Europe/Zurich', source.cadence).key;
    await db.query('INSERT INTO radar_feed_jobs(id,source_id,period) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [randomUUID(),source.id,period]);
  }
  await db.query("UPDATE radar_feed_jobs SET status='failed' WHERE status='running' AND attempts>=3 AND next_attempt<=now()");
  let processed = 0;
  for (; processed < 20; processed++) {
    const job = (await db.query<Job>(`UPDATE radar_feed_jobs SET status='running',attempts=attempts+1,next_attempt=now()+interval '5 minutes'
      WHERE id=(SELECT job.id FROM radar_feed_jobs job JOIN radar_sources source ON source.id=job.source_id
        WHERE job.status IN ('pending','running') AND job.attempts<3 AND job.next_attempt<=now() AND source.enabled AND source.mode='feed'
        ORDER BY job.next_attempt,job.id LIMIT 1 FOR UPDATE OF job SKIP LOCKED)
      RETURNING id,source_id,attempts`)).rows[0];
    if (!job) break;
    try {
      await refresh(job.source_id, job.id);
      await db.query("UPDATE radar_feed_jobs SET status='review' WHERE id=$1 AND attempts=$2", [job.id,job.attempts]);
    } catch {
      await db.query("UPDATE radar_feed_jobs SET status=$3,next_attempt=now()+attempts*interval '5 minutes' WHERE id=$1 AND attempts=$2",
        [job.id,job.attempts,job.attempts >= 3 ? 'failed' : 'pending']);
    }
  }
  return processed;
}
