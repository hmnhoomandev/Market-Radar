// "Get postings" from TechMap (docs/guided-data-plan.md §3): say which postings (step "What"), count them for one
// request, then look at what a download takes from the quota and try a few first or take all (step "Download"). The
// postings go on to the same check and Load as a file.

import Link from 'next/link';
import s from './quality.module.css';
import { dayLabel, number } from '../../../lib/format';
import { TECHMAP_PAGE_SIZE } from '../../../lib/sources/techmap/client';
import { FlowSteps } from './flow';
import { SubmitButton } from './submit';
import { countPostings, fetchPostings } from './techmap-actions';
import { PendingRadar } from './waiting';

export type TechmapChoice = { since: string; until: string; level: 'beginner' | 'all'; total: number | null };

/** The requests of a first try: 30 postings. */
export const TRIAL_PAGES = 3;

export function TechmapDialog({ choice, left, hasKey, loadedThrough }: { choice: TechmapChoice; left: number; hasKey: boolean; loadedThrough: string | null }) {
  const { since, until, level, total } = choice;
  if (total !== null) return <Download choice={choice} total={total} left={left} />;
  return <>
    <FlowSteps kind="techmap" at={1} />
    <section className={`panel ${s.step}`} aria-label="Which postings">
      <h2>Which postings?</h2>
      <p>Already filled in: {loadedThrough ? `from ${dayLabel(loadedThrough)}, the last day loaded,` : 'the last three months,'} for beginners. Usually you change nothing.</p>
      {!hasKey && <p className="notice" role="alert">Add RAPIDAPI_KEY to .env.local and restart the server to use TechMap.</p>}
      {hasKey && left < 1 && <p className="notice" role="alert">The free plan has no request left. <Link href="/quality?add=file">Upload a file instead</Link>.</p>}
      <form className={s.review} action={countPostings}>
        <div className={s.upload}>
          <label>Posted from <input type="date" name="since" defaultValue={since} required /></label>
          <label>to <input type="date" name="until" defaultValue={until} required /></label>
          <label>Level <select name="level" defaultValue={level}><option value="beginner">Beginners only</option><option value="all">All levels</option></select></label>
        </div>
        <div className={s.foot}>
          <span>Next: we only count. Uses 1 of your {number(left)} requests, about 3 seconds.</span>
          <SubmitButton className={`button ${s['big-button']}`} busy="Counting…" disabled={!hasKey || left < 1}>Count the postings</SubmitButton>
        </div>
        <PendingRadar title="Counting the postings" seconds={3} />
      </form>
    </section>
  </>;
}

function Download({ choice, total, left }: { choice: TechmapChoice; total: number; left: number }) {
  const { since, until, level } = choice;
  const needed = Math.ceil(total / TECHMAP_PAGE_SIZE);
  const pages = Math.min(needed, left);
  const reachable = Math.min(total, pages * TECHMAP_PAGE_SIZE);
  const back = `/quality?${new URLSearchParams({ add: 'techmap', since, until, level })}`;
  const trial = pages > TRIAL_PAGES;
  return <>
    <FlowSteps kind="techmap" at={2} />
    <section className={`panel ${s.step}`} aria-label="Download">
      <h2>{number(total)} {total === 1 ? 'posting' : 'postings'} found</h2>
      <p>{total === 0 ? 'Nothing matches these dates and this level.'
        : pages === 0 ? 'There is no request left to download them.'
          : reachable < total ? `${number(left)} requests are left: they get the oldest ${number(reachable)}. Cost: free.`
            : `You have ${number(left)} requests left, enough for all of them. Cost: free.`}</p>
      <form className={s.review} action={fetchPostings}>
        <input type="hidden" name="since" value={since} />
        <input type="hidden" name="until" value={until} />
        <input type="hidden" name="level" value={level} />
        <input type="hidden" name="total" value={total} />
        {pages > 0 && <div>
          <div className={s.budget} aria-hidden="true"><i style={{ width: `${(100 * pages) / left}%` }} /></div>
          <p className={s.budgetText}><span>{number(pages)} {pages === 1 ? 'request' : 'requests'} will be used</span><span>{number(left - pages)} stay for later</span></p>
        </div>}
        <div className={s.foot}>
          {trial
            ? <SubmitButton className={s.plain} name="pages" value={TRIAL_PAGES} busy="Starting…">Try {TRIAL_PAGES * TECHMAP_PAGE_SIZE} postings first ({TRIAL_PAGES} requests)</SubmitButton>
            : <Link className={s.plain} href={back}>Change the dates or the level</Link>}
          {pages > 0
            ? <SubmitButton className={`button ${s['big-button']}`} busy="Starting…">Download {reachable < total ? number(reachable) : `all ${number(total)}`}</SubmitButton>
            : <Link className={`button ${s['big-button']}`} href={back}>Change the dates</Link>}
        </div>
        {trial && <Link className={s.plain} href={back}>Change the dates or the level</Link>}
      </form>
    </section>
  </>;
}
