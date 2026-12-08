import { closeDatabase } from '../lib/db';
import { runFeedJobs } from '../lib/feed-jobs';

async function main() {
  try {
    console.log(`Completed ${await runFeedJobs()} feed job attempts.`);
  } finally { await closeDatabase(); }
}

main().catch(() => { console.error('Feed scheduling failed. Check the database configuration.'); process.exitCode = 1; });
