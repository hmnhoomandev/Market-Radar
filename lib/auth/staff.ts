import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { database } from '../data/db';

const derive = promisify(scrypt);
export type StaffRole = 'viewer' | 'editor';
type Staff = { id: string; role: StaffRole; generation: number; secret: string; failures: number; retry_after: Date | null };

async function seal(password: string, salt: Buffer) {
  return await derive(password, salt, 64) as Buffer;
}

export async function setStaff(email: string, role: StaffRole, password: string) {
  email = email.trim().toLowerCase();
  if (email !== 'admin' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) throw new Error('Enter admin or a valid staff email.');
  if (!['viewer','editor'].includes(role) || password.length < 16 || password.length > 256) throw new Error('Choose a valid role and a password between 16 and 256 characters.');
  const salt = randomBytes(32);
  const key = await seal(password, salt);
  const db = await database();
  await db.query(`INSERT INTO radar_staff(id,email,role,secret) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO UPDATE
    SET role=excluded.role,secret=excluded.secret,enabled=true,generation=radar_staff.generation+1,failures=0,retry_after=NULL`,
    [randomUUID(),email,role,salt.toString('hex') + ':' + key.toString('hex')]);
}

export async function disableStaff(email: string) {
  const db = await database();
  await db.query('UPDATE radar_staff SET enabled=false,generation=generation+1 WHERE email=$1', [email.trim().toLowerCase()]);
}

export async function readStaff(id: string, generation: string) {
  const db = await database();
  const result = await db.query<{ role: StaffRole }>('SELECT role FROM radar_staff WHERE id=$1 AND generation::text=$2 AND enabled', [id,generation]);
  return result.rows[0]?.role ?? null;
}

export async function checkStaff(email: string, password: string) {
  if (!email || email.length > 254 || !password || password.length > 256) return null;
  const db = await database();
  return db.transaction(async tx => {
    const row = (await tx.query<Staff>('SELECT * FROM radar_staff WHERE email=$1 AND enabled FOR UPDATE', [email.trim().toLowerCase()])).rows[0];
    if (row?.retry_after && new Date(row.retry_after).getTime() > Date.now()) return null;
    const [salt, stored] = row?.secret.split(':') ?? ['00'.repeat(32),'00'.repeat(64)];
    const key = await seal(password, Buffer.from(salt,'hex'));
    if (!timingSafeEqual(key, Buffer.from(stored,'hex')) || !row) {
      if (row) await tx.query(`UPDATE radar_staff SET failures=CASE WHEN failures>=4 THEN 0 ELSE failures+1 END,
        retry_after=CASE WHEN failures>=4 THEN now()+interval '5 minutes' ELSE NULL END WHERE id=$1`, [row.id]);
      return null;
    }
    if (row.failures || row.retry_after) await tx.query('UPDATE radar_staff SET failures=0,retry_after=NULL WHERE id=$1', [row.id]);
    return { id: row.id, generation: row.generation, role: row.role };
  });
}
