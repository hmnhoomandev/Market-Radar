import Link from 'next/link';
import { editorEnabled } from '../../lib/auth/session';
import { cookies } from 'next/headers';
import { datasetSummary, currentDataset } from '../../lib/data/dataset';
import { dayLabel, number } from '../../lib/format';
import { PageHead } from '../components/page-head';
import { Panel } from '../components/panel';

export default async function Settings() {
  const [{ staff }, summary, store] = await Promise.all([currentDataset(), datasetSummary(), cookies()]);
  const collapsed = store.get('radar_sidebar')?.value === 'collapsed';
  return <main id="content">
    <PageHead title="Settings" />
    <div className="settings">
      {editorEnabled() && <Panel title="Account">
        <dl className="facts">
          <dt>Signed in</dt><dd>{staff ? (staff.id === 'local' ? 'Admin' : 'Staff account') : 'No, you are a guest'}</dd>
          <dt>Role</dt><dd>{staff ? (staff.role === 'editor' ? 'Editor: can run reference syncs and save spot checks' : 'Viewer') : '—'}</dd>
        </dl>
        {staff ? <p className="empty settings-note">Sign out from the bottom of the menu.</p>
          : <p className="button-row"><Link className="button" href="/signin">Sign in</Link></p>}
      </Panel>}
      <Panel title="Data you see">
        <dl className="facts">
          <dt>Dataset</dt><dd>{summary.kind === 'real' ? 'Real: Swiss job postings from the sources on Data Sources and Quality'
            : summary.kind === 'open' ? 'Public: Swiss job postings from Headcount Labs (ODbL 1.0)' : 'Demo: invented postings for guests'}</dd>
          <dt>IT postings</dt><dd>{summary.jobs === null ? 'not available' : number(summary.jobs)}</dd>
          <dt>As of</dt><dd>{summary.asOf ? dayLabel(summary.asOf) : '—'}</dd>
        </dl>
        {staff && <p className="button-row"><Link className="button quiet" href="/quality">How the data was cleaned</Link></p>}
      </Panel>
      {staff?.role === 'editor' && <Panel title="Reports and policy">
        <Link href="/settings/monitor" className="button quiet">Manage schedules, test email and policy rules</Link>
      </Panel>}
      <Panel title="Menu">
        <p className="empty">The menu on the left is {collapsed ? 'collapsed to icons' : 'open'}. Use the arrow button at its top to switch; the choice is remembered in this browser. On a phone the menu opens from the ☰ button.</p>
      </Panel>
      <Panel title="About">
        <p className="empty">Market Radar shows where Swiss IT jobs are, which roles and skills employers ask for and how open the jobs are to beginners. It is built for Powercoders career coaching.</p>
      </Panel>
    </div>
  </main>;
}
