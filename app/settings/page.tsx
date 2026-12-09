import Link from 'next/link';
import { cookies } from 'next/headers';
import { datasetSummary, currentDataset } from '../../lib/data/dataset';
import { dayLabel, number } from '../../lib/format';

export default async function Settings() {
  const [{ staff }, summary, store] = await Promise.all([currentDataset(), datasetSummary(), cookies()]);
  const collapsed = store.get('radar_sidebar')?.value === 'collapsed';
  return <main id="content">
    <div className="page-head"><div><h1>Settings<span>.</span></h1><p>Your account, the data you see and how the menu behaves.</p></div></div>
    <div className="settings">
      <section className="panel"><h2>Account</h2>
        <dl className="facts">
          <dt>Signed in</dt><dd>{staff ? (staff.id === 'local' ? 'Local editor' : 'Staff account') : 'No, you are a guest'}</dd>
          <dt>Role</dt><dd>{staff ? (staff.role === 'editor' ? 'Editor: can run reference syncs and save spot checks' : 'Viewer') : '—'}</dd>
        </dl>
        <div className="actions">{staff ? <span>Sign out from the bottom of the menu.</span> : <Link href="/signin">Sign in</Link>}</div>
      </section>
      <section className="panel"><h2>Data you see</h2>
        <dl className="facts">
          <dt>Dataset</dt><dd>{summary.kind === 'real' ? 'Real: the x28 sample of Swiss job postings' : 'Demo: invented postings for guests'}</dd>
          <dt>IT postings</dt><dd>{summary.jobs === null ? 'not available' : number(summary.jobs)}</dd>
          <dt>As of</dt><dd>{summary.asOf ? dayLabel(summary.asOf) : '—'}</dd>
        </dl>
        <p>Only signing in switches between demo and real data, so a guest never sees the real market.</p>
        {staff && <div className="actions"><Link href="/quality">How the data was cleaned</Link></div>}
      </section>
      <section className="panel"><h2>Menu</h2>
        <p>The menu on the left is {collapsed ? 'collapsed to icons' : 'open'}. Use the arrow button at its top to switch; the choice is remembered in this browser. On a phone the menu opens from the ☰ button.</p>
      </section>
      <section className="panel"><h2>About</h2>
        <p>Market Radar shows where Swiss IT jobs are, which roles and skills employers ask for and how open the jobs are to beginners. It is built for Powercoders career coaching.</p>
      </section>
    </div>
  </main>;
}
