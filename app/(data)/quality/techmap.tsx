// "Get postings" from TechMap (docs/quality-page-plan.md step 5): choose what, count it for one request, then fetch.
// The fetched postings go on to the same preview and Load as a file.

import Link from 'next/link';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { number } from '../../../lib/format';
import { TECHMAP_PAGE_SIZE } from '../../../lib/sources/techmap/client';
import { SubmitButton } from './submit';
import { countPostings, fetchPostings } from './techmap-actions';
import { Steps } from './upload';

export type TechmapChoice = { since: string; until: string; level: 'beginner' | 'all'; total: number | null };

export function TechmapDialog({ choice, left, hasKey, loadedThrough }: { choice: TechmapChoice; left: number; hasKey: boolean; loadedThrough: string | null }) {
  const { since, until, level, total } = choice;
  const pages = total === null ? 0 : Math.min(Math.ceil(total / TECHMAP_PAGE_SIZE), left);
  const reachable = total === null ? 0 : Math.min(total, pages * TECHMAP_PAGE_SIZE);
  return <Panel id="add" title="Get postings from TechMap" tools={<Link href="/quality">Close</Link>}
    info="IT postings in Switzerland, without the provider's own duplicates, oldest first. A count costs one request; a request brings up to 10 postings. Postings already loaded are recognised and not stored again.">
    <Steps names={['Choose and count', 'Fetch', 'Check and preview', 'Load', 'Read with AI']} at={total === null ? 0 : 1} />
    {!hasKey && <p className="notice" role="alert">Add RAPIDAPI_KEY to .env.local and restart the server to use TechMap.</p>}
    <form className={s.review}>
      <div className={s.upload}>
        <label>Level <select name="level" defaultValue={level}><option value="beginner">Beginners only</option><option value="all">All levels</option></select></label>
        <label>Posted from <input type="date" name="since" defaultValue={since} required /></label>
        <label>to <input type="date" name="until" defaultValue={until} required /></label>
      </div>
      {loadedThrough && <p className={s.note}>Loaded so far up to {loadedThrough}.</p>}
      {total !== null && <>
        <input type="hidden" name="total" value={total} />
        <p className={s.found}><b>{number(total)} postings match.</b> {pages === 0
          ? 'There is no request left to fetch them.'
          : reachable < total
            ? `${number(left)} requests are left: they fetch the oldest ${number(reachable)}. Cost: free.`
            : `Fetching all of them takes ${number(pages)} of your ${number(left)} requests. Cost: free.`}</p>
      </>}
      <div className="actions">
        {total !== null && pages > 0 && <SubmitButton className="button" formAction={fetchPostings} busy={`Fetching… about ${Math.ceil(pages * 1.5)} s`}>Fetch {number(reachable)} postings</SubmitButton>}
        <SubmitButton className="button quiet" formAction={countPostings} busy="Counting…" disabled={!hasKey || left < 1}>{total === null ? 'Count' : 'Count again'} (1 request)</SubmitButton>
      </div>
      <small className={s.dim}>{number(left)} requests left. Change the level or a date, then count again before fetching.</small>
    </form>
  </Panel>;
}
