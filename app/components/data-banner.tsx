import Link from 'next/link';
import { datasetSummary } from '../../lib/data/dataset';
import { number } from '../../lib/format';

const day = (value: string | null) => (value
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'))
  : 'unknown date');

/** The strip above every market page that says which data it shows (docs/restructure-plan.md R4). */
export async function DataBanner() {
  const { kind, jobs, asOf } = await datasetSummary();
  if (kind === 'real') return <div className="databar" data-kind="real" role="note">
    <span className="dot" aria-hidden="true" />
    <span><b>Real data.</b> x28 sample of Swiss job postings{jobs !== null && <> · {number(jobs)} IT postings</>} · as of {day(asOf)}.</span>
    <span className="aside"><Link href="/quality">How it was cleaned</Link></span>
  </div>;
  return <div className="databar" data-kind="demo" role="note">
    <span className="dot" aria-hidden="true" />
    <span><b>Demo data.</b> Invented postings that show how the radar works. <Link href="/signin">Sign in</Link> to see the real Swiss IT market.</span>
    <span className="aside">Synthetic{jobs !== null && <> · {number(jobs)} postings</>}</span>
  </div>;
}
