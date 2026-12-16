import Link from 'next/link';
import { editorEnabled } from '../../lib/auth/session';
import { datasetSummary } from '../../lib/data/dataset';
import { dayLabel, number } from '../../lib/format';
import { HEADCOUNT_ATTRIBUTION } from '../../lib/sources/headcountlabs/adapter';

/**
 * Which data a market page shows, next to its title (docs/redesign-plan.md V3, restructure R4): green for real
 * postings (all sources for staff, Headcount Labs for guests), amber for invented demo postings. Hover or focus
 * explains it.
 */
export async function DataBadge() {
  const { kind, jobs, asOf } = await datasetSummary();
  if (kind === 'real') return <div className="data-badge" data-kind="real" role="note" tabIndex={0}>
    <span className="dot" aria-hidden="true" /><b>Staff data</b><span className="sep" aria-hidden="true" />
    <Link href="/quality">{jobs === null ? 'Sources' : <>{number(jobs)} jobs</>}</Link>
    <span className="tip">Swiss IT job postings from the sources on the data page, as of {dayLabel(asOf)}. They are samples, so shares describe
      these postings, not the whole Swiss market. The link shows where they come from and how they were cleaned.</span>
  </div>;
  if (kind === 'open') return <div className="data-badge" data-kind="real" role="note" tabIndex={0}>
    <span className="dot" aria-hidden="true" /><b>Headcount Labs data</b>
    {editorEnabled() && <><span className="sep" aria-hidden="true" /><Link href="/signin">Sign in</Link></>}
    <span className="tip">{jobs === null ? 'Real' : number(jobs)} Swiss IT job postings as of {dayLabel(asOf)}. {HEADCOUNT_ATTRIBUTION}. A sample, not
      the whole Swiss market.</span>
  </div>;
  return <div className="data-badge" data-kind="demo" role="note" tabIndex={0}>
    <span className="dot" aria-hidden="true" /><b>Demo data</b>
    {editorEnabled() && <><span className="sep" aria-hidden="true" /><Link href="/signin">Sign in for real data</Link></>}
    <span className="tip">Invented postings{jobs !== null && <> ({number(jobs)}, as of {dayLabel(asOf)})</>} that show how the radar works.</span>
  </div>;
}
