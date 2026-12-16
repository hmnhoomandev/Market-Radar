import { cookies } from 'next/headers';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { databaseEnabled } from '../data/db';
import { checkStaff, readStaff, type StaffRole } from './staff';

const hash = (text: string) => createHash('sha256').update(text).digest();
const configured = () => (process.env.SESSION_SECRET?.length ?? 0) >= 32;
const local = () => Boolean(process.env.EDITOR_PASSWORD && process.env.LOCAL_DATABASE === '1' && !process.env.DATABASE_URL);
export const editorEnabled = () => configured() && databaseEnabled();
/** The login of the local editor; staff accounts sign in with their e-mail. */
const admin = 'admin';
const localSignInEnabled = () => configured() && local();
const signature = (payload: string) => createHmac('sha256', process.env.SESSION_SECRET ?? '').update(payload).digest('hex');

export async function staffSession(): Promise<{ id: string; role: StaffRole } | null> {
  if (!editorEnabled()) return null;
  const [id, generation, expiry, token] = ((await cookies()).get('radar_session')?.value ?? '').split('.');
  const payload = [id,generation,expiry].join('.');
  if (!token || Number(expiry) <= Date.now() || !timingSafeEqual(hash(token), hash(signature(payload)))) return null;
  if (id === 'local') return local() ? { id, role: 'editor' } : null;
  const role = await readStaff(id,generation);
  return role ? { id, role } : null;
}

export async function staffRole() {
  return (await staffSession())?.role ?? null;
}

export async function isEditor() {
  return await staffRole() === 'editor';
}

export async function requireEditor() {
  if (!await isEditor()) throw new Error('Editor access is required.');
}

export async function signOut() {
  (await cookies()).delete('radar_session');
}

export async function signIn(login: string, password: string) {
  if (!editorEnabled()) return null;
  const user = login.toLowerCase() === admin && localSignInEnabled() && timingSafeEqual(hash(password), hash(process.env.EDITOR_PASSWORD ?? ''))
    ? { id: 'local', generation: 1, role: 'editor' as const }
    : await checkStaff(login,password);
  if (!user) return null;
  const expiry = String(Date.now() + 8 * 60 * 60 * 1000);
  const payload = [user.id,user.generation,expiry].join('.');
  (await cookies()).set('radar_session', payload + '.' + signature(payload), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && process.env.LOCAL_HTTP !== '1',
    path: '/', maxAge: 8 * 60 * 60,
  });
  return user.role;
}
