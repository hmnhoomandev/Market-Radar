import { cookies } from 'next/headers';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const hash = (text: string) => createHash('sha256').update(text).digest();
export const editorEnabled = () => Boolean(process.env.EDITOR_PASSWORD && (process.env.SESSION_SECRET?.length ?? 0) >= 32);
const signature = (expiry: string) => createHmac('sha256', process.env.SESSION_SECRET ?? '').update(expiry).digest('hex');

export async function isEditor() {
  if (!editorEnabled()) return false;
  const [expiry, token] = ((await cookies()).get('radar_session')?.value ?? '').split('.');
  return Boolean(token && Number(expiry) > Date.now() && timingSafeEqual(hash(token), hash(signature(expiry))));
}

export async function requireEditor() {
  if (!await isEditor()) throw new Error('Editor access is required.');
}

export async function signIn(password: string) {
  if (!editorEnabled() || !timingSafeEqual(hash(password), hash(process.env.EDITOR_PASSWORD ?? ''))) return false;
  const expiry = String(Date.now() + 8 * 60 * 60 * 1000);
  (await cookies()).set('radar_session', expiry + '.' + signature(expiry), { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && process.env.LOCAL_HTTP !== '1', path: '/', maxAge: 8 * 60 * 60 });
  return true;
}
