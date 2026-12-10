import { redirect } from 'next/navigation';
import { editorEnabled, localSignInEnabled, staffSession } from '../../lib/auth/session';
import { one, type Query } from '../../lib/query';
import { signInAction } from './actions';
import { PageHead } from '../components/page-head';

export default async function SignIn({ searchParams }: { searchParams: Promise<Query> }) {
  if (!editorEnabled() || await staffSession()) redirect('/');
  const failed = one(await searchParams, 'error') !== '';
  const local = localSignInEnabled();
  return <main id="content">
    <PageHead title="Sign in" />
    <section className="panel form-card">
      <p className="form-lead">Powercoders staff see the real Swiss IT market from the x28 sample. Everyone else sees invented demo data, no sign-in needed.</p>
      {failed && <p className="notice" role="alert">Sign-in failed. Check the email and password.</p>}
      <form action={signInAction}>
        <label>Email<input type="email" name="email" autoComplete="username" required={!local} />
          {local && <small>Leave it empty to sign in as the local editor.</small>}</label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button>Sign in</button>
      </form>
    </section>
  </main>;
}
