import Link from 'next/link';
import { PageHead } from '../../components/page-head';
import { BrowserReports } from '../../components/browser-reports';
import { Panel } from '../../components/panel';
import { Icon } from '../../components/icons';
import { staffSession } from '../../../lib/auth/session';
import { database, databaseEnabled } from '../../../lib/data/db';
import { dayLabel } from '../../../lib/format';
import { one, type Query } from '../../../lib/query';
import { listReports, mayChange, REPORT_NAME_MAX } from '../../../lib/reports';
import { deleteReportAction, renameReportAction } from './actions';
import s from './reports.module.css';

const pageLabels = { overview: 'Overview', builder: 'Builder' } as const;
const done: Record<string, string> = { renamed: 'Report renamed.', deleted: 'Report deleted.' };

/** The team's saved questions (docs/insights-plan.md I10): open, rename or delete. Staff only. */
export default async function Reports({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const session = await staffSession();
  const reports = session && databaseEnabled() ? await listReports(await database()) : null;
  if (!session) return <>
    <PageHead title="Saved reports" info="Save views from Overview and Builder for later." />
    <Panel title="Your reports"><BrowserReports /></Panel>
  </>;
  const error = one(query, 'error');
  const status = done[one(query, 'done')];

  return <>
    <PageHead title="Saved reports" info="Questions the team saved from the Overview or the Builder. A report keeps the address, so it opens with today's data. Everyone signed in sees every report; the author or an editor can rename or delete it." />
    {error && <p className="notice" role="alert">{error}</p>}
    {status && <p className="notice" role="status" data-tone="ok">{status}</p>}
    {session && !reports && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {reports && !reports.length && <Panel title="No saved reports yet">
      <p className="empty">Open the Overview or the Builder, choose filters, and use <b>Save</b> at the top right. The report appears here for the whole team.</p>
      <p className="button-row"><Link className="button quiet" href="/builder">Open the Builder</Link></p>
    </Panel>}
    {session && reports && reports.length > 0 && <Panel title={`${reports.length} ${reports.length === 1 ? 'report' : 'reports'}`}>
      <ul className={s.list}>
        {reports.map(report => <li key={report.id} className={s.item}>
          <Link className={s.open} href={report.path} prefetch={false}>
            <span className={s.kind}><Icon name={report.page === 'builder' ? 'builder' : 'overview'} size={16} />{pageLabels[report.page]}</span>
            <b>{report.name}</b>
            <span className={s.meta}>{report.author} · {dayLabel(report.updated_at)}</span>
            <Icon name="arrow" size={15} className="go" />
          </Link>
          {mayChange(session, report) && <div className={s.manage}>
            <details>
              <summary>Rename</summary>
              <form action={renameReportAction} className={s.form}>
                <input type="hidden" name="id" value={report.id} />
                <input name="name" defaultValue={report.name} maxLength={REPORT_NAME_MAX} required aria-label={`New name for ${report.name}`} />
                <button>Save name</button>
              </form>
            </details>
            <details>
              <summary>Delete</summary>
              <form action={deleteReportAction} className={s.form}>
                <input type="hidden" name="id" value={report.id} />
                <span>Delete it for the whole team?</span>
                <button className={s.danger}>Delete</button>
              </form>
            </details>
          </div>}
        </li>)}
      </ul>
    </Panel>}
    <BrowserReports aside />
  </>;
}
