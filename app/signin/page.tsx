import { redirect } from 'next/navigation';
import { editorEnabled, staffSession } from '../../lib/auth/session';
import { one, type Query } from '../../lib/query';
import { signInAction } from './actions';
import { PageHead } from '../components/page-head';

export default async function SignIn({ searchParams }: { searchParams: Promise<Query> }) {
  if (!editorEnabled() || await staffSession()) redirect('/');
  const failed = one(await searchParams, 'error') !== '';
  return <main id="content">
    <PageHead title="Sign in" />
    <section className="panel form-card">
      <p className="form-lead">Powercoders staff see the job postings from every source. Everyone else sees the market figures from public Headcount Labs data, no sign-in needed.</p>
      {failed && <p className="notice" role="alert">Sign-in failed. Check the login and password.</p>}
      <form action={signInAction}>
        <label>Login<input type="text" name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button>Sign in</button>
      </form>
    </section>
  </main>;
}
