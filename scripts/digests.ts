import { closeDatabase } from '../lib/db';
import { scheduleDigests } from '../lib/delivery';

async function main() {
  try {
    await scheduleDigests();
    console.log('Digest scheduling run completed.');
  } finally {
    await closeDatabase();
  }
}

main().catch(() => {
  console.error('Digest scheduling failed. Check the database configuration.');
  process.exitCode = 1;
});
