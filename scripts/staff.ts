import { buffer } from 'node:stream/consumers';
import { closeDatabase } from '../lib/data/db';
import { disableStaff, setStaff } from '../lib/auth/staff';

async function main() {
  const [command,email,role] = process.argv.slice(2);
  try {
    if (command === 'disable' && email) await disableStaff(email);
    else if (command === 'set' && email && (role === 'viewer' || role === 'editor') && !process.stdin.isTTY) {
      const password = (await buffer(process.stdin)).toString('utf8').replace(/\r?\n$/, '');
      await setStaff(email,role,password);
    } else throw new Error('Use set <email> <viewer|editor> with a password on stdin, or disable <email>.');
    console.log('Staff change saved.');
  } finally { await closeDatabase(); }
}

main().catch(error => { console.error(error instanceof Error && !('code' in error) ? error.message : 'Staff change failed.'); process.exitCode = 1; });
