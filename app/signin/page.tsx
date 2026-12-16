import { redirect } from 'next/navigation';
import { editorEnabled, staffSession } from '../../lib/auth/session';
import { one, type Query } from '../../lib/query';
import { signInAction } from './actions';
import { PageHead } from '../components/page-head';

export default async function SignIn({ searchParams }: { searchParams: Promise<Query> }) {
  if (!editorEnabled() || await staffSession()) redirect('/');
  const failed = one(await searchParams, 'error') !== '';
  return <main id="content">
    <PageHead title="Staff sign in" />
    <section className="panel form-card">
      <p className="form-lead">Use your Powercoders staff account to open Jobs and shared reports. Editors can also import postings, review data and manage Market Pulse.</p>
      {failed && <p className="notice" role="alert">Sign-in failed. Check your details or try again in five minutes.</p>}
      <form action={signInAction}>
        <label>{process.env.DATABASE_URL ? 'Staff email' : 'Email or login'}<input type={process.env.DATABASE_URL ? 'email' : 'text'} name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
        <button>Sign in</button>
      </form>
    </section>
  </main>;
}
