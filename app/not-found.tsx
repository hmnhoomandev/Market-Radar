import Link from 'next/link';
import { Panel } from './components/panel';

/** An address that matches no page; rendered inside the app's frame, so the menu stays (docs/redesign-plan.md step 6). */
export default function NotFound() {
  return <main id="content">
    <div className="state">
      <Panel title="Page not found">
        <p className="empty">There is no page at this address. It may have moved, or the link may be cut short.</p>
        <p className="button-row"><Link className="button" href="/">Overview</Link><Link className="button quiet" href="/jobs">Jobs</Link></p>
      </Panel>
    </div>
  </main>;
}
