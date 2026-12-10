import Link from 'next/link';
import { Panel } from '../../../components/panel';

/** An unknown posting id. A link to a real posting also lands here for guests, who only see the demo data. */
export default function PostingNotFound() {
  return <Panel title="Posting not found">
    <p className="empty">There is no posting with this address in the data you can see. Real postings open only for signed-in staff;
      guests see the invented demo postings.</p>
    <p className="button-row"><Link className="button quiet" href="/jobs">All jobs</Link>
      <Link className="button" href="/signin">Sign in</Link></p>
  </Panel>;
}
