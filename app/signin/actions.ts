'use server';

import { redirect } from 'next/navigation';
import { signIn, signOut } from '../../lib/auth/session';

export async function signInAction(form: FormData) {
  const role = await signIn(String(form.get('email') ?? '').trim(), String(form.get('password') ?? ''));
  redirect(role ? '/' : '/signin?error=1');
}

export async function signOutAction() {
  await signOut();
  redirect('/');
}
