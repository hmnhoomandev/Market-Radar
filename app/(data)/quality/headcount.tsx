// The Headcount Labs steps (docs/headcountlabs-plan.md §3.6): download everything (free), choose a portion and see what
// loading it would do and what reading it costs, then load. Below them: what the loaded data looks like, and the
// employers left out.

import Link from 'next/link';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { number } from '../../../lib/format';
import { keyStatus } from '../../../lib/ai/openrouter';
import type { Connection } from '../../../lib/data/db';
import { exclusionReasons } from '../../../lib/domain/vocabulary';
import { syncStatus } from '../../../lib/pipeline/headcount-download';
import { inboxSummary, previewPortion, sourceQuality, TRIAL_PORTION, type InboxSummary, type SourceQuality } from '../../../lib/pipeline/headcount-load';
import { listMarks, markCandidates, seedMarks } from '../../../lib/pipeline/marks';
import { HEADCOUNT_ATTRIBUTION, HEADCOUNT_SOURCE } from '../../../lib/sources/headcountlabs/adapter';
import { headcountUsage } from '../../../lib/sources/headcountlabs/client';
import { FlowSteps } from './flow';
import { SubmitButton } from './submit';
import { downloadPostings, loadPostings, markEmployer } from './headcount-actions';

const money = (value: number) => `USD ${value < 0.1 ? value.toFixed(3) : value.toFixed(2)}`;
const day = (value: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value));
export const reasonLabels = { reseller: 'reseller', suspicious: 'suspicious', placeholder: 'not an employer name', other: 'other' } as const;

export async function HeadcountStep({ db, size, again }: { db: Connection; size: string | undefined; again: boolean }) {
  await seedMarks(db);
  const inbox = await inboxSummary(db);
  const sync = await syncStatus(db);
  const download = again || inbox.downloaded === 0 || sync.state !== null && inbox.waiting === 0;
  const quality = await sourceQuality(db, HEADCOUNT_SOURCE);
  return <>
    <FlowSteps kind="headcount" at={download ? 1 : 2} />
    {download
      ? <Download db={db} inbox={inbox} interrupted={sync.state !== null} since={sync.watermark} />
      : <Portion db={db} inbox={inbox} interrupted={sync.state !== null} size={size} />}
    {quality.jobs > 0 && <Quality quality={quality} />}
    {inbox.downloaded > 0 && <Marks db={db} />}
  </>;
}

async function Download({ db, inbox, interrupted, since }: { db: Connection; inbox: InboxSummary; interrupted: boolean; since: string | null }) {
  const hasKey = Boolean(process.env.HEADCOUNT_LABSAPI_KEY);
  const usage = await headcountUsage(db);
  const changes = since !== null && !interrupted;
  return <section className={`panel ${s.step}`} aria-label="Download">
    <h2>{interrupted ? 'Continue the download' : changes ? `Get what changed since ${day(since)}` : 'Download all Swiss IT postings'}</h2>
    <p>{interrupted ? `It stopped before the end; ${number(inbox.downloaded)} postings are kept.`
      : changes ? 'New, changed and closed postings.'
        : 'Several thousand postings of all levels, in about twice as many records (the service counts two for each).'} Free: {number(usage.recordsLeft)} of the 100,000 records of this month are left. A few minutes. Nothing reaches the market pages yet.</p>
    {!hasKey && <p className="notice" role="alert">Add HEADCOUNT_LABSAPI_KEY to .env.local and restart the server.</p>}
    <form className={s.review} action={downloadPostings}>
      <div className={s.foot}>
        {inbox.downloaded === 0 && !interrupted
          ? <SubmitButton className={s.plain} name="pages" value={1} busy="Starting…">Get one page first (up to 250)</SubmitButton>
          : <Link className={s.plain} href="/quality?add=headcount">Back to the portion</Link>}
        <SubmitButton className={`button ${s['big-button']}`} busy="Starting…" disabled={!hasKey}>{interrupted ? 'Continue' : changes ? 'Get the changes' : 'Download all'}</SubmitButton>
      </div>
    </form>
  </section>;
}

async function Portion({ db, inbox, interrupted, size }: { db: Connection; inbox: InboxSummary; interrupted: boolean; size: string | undefined }) {
  const chosen = size && /^\d{1,5}$/.test(size) ? Number(size) : TRIAL_PORTION;
  const n = Math.min(chosen, inbox.waiting);
  const preview = n > 0 || inbox.changed > 0 ? await previewPortion(db, n) : null;
  const remaining = preview ? await keyStatus().then(status => status.remaining, () => null) : null;
  const report = preview?.report;
  const fresh = report ? report.new + report.to_check : 0;
  return <section className={`panel ${s.step}`} aria-label="Portion">
    <h2>{inbox.waiting > 0 ? `${number(inbox.waiting)} downloaded ${inbox.waiting === 1 ? 'posting waits' : 'postings wait'}` : inbox.changed > 0 ? `${number(inbox.changed)} loaded postings changed` : 'Everything downloaded is loaded'}</h2>
    <p>{number(inbox.downloaded)} downloaded, {number(inbox.loaded)} loaded{inbox.marked > 0 && <>, {number(inbox.marked)} held back from marked employers</>}{inbox.unusable > 0 && <>, {number(inbox.unusable)} unusable</>}.{preview && ' Nothing new is stored until you press Load.'}</p>
    {interrupted && <p className="notice">The last download stopped before the end. <Link href="/quality?add=headcount&get=1">Continue it</Link> before or after loading.</p>}
    {inbox.waiting > 0 && <form className={s.upload} action="/quality">
      <input type="hidden" name="add" value="headcount" />
      <label>How many now? <input type="number" name="n" min={1} max={inbox.waiting} defaultValue={n} required /></label>
      <button className="quiet">Show</button>
    </form>}
    {report && <>
      <ul className={s.funnel}>
        <li><span>In this portion</span><span>{number(report.arrived)}</span></li>
        {([['Unreadable', report.invalid], ['Already loaded, updated', report.known], ['Same job as in another source', report.linked], ['Not an IT job by its title', report.not_it]] as const)
          .filter(([, count]) => count > 0).map(([label, count]) => <li key={label}><span>− {label}</span><span>{number(count)}</span></li>)}
        <li><span>New jobs{report.to_check > 0 && ` (${number(report.to_check)} of them may repeat another)`}</span><span>{number(fresh)}</span></li>
      </ul>
      <p>{fresh > 0 ? <>Loading is free. The AI reading afterwards costs about {money(preview!.estimatedUsd)}{remaining !== null && <>; the key has {money(remaining)} left</>}. You confirm it in the next step.</>
        : 'Loading is free and needs no AI reading for jobs you already have.'}</p>
      {report.linked_sample.length > 0 && <details><summary>Same job as in another source (first {report.linked_sample.length})</summary><ul>{report.linked_sample.map(item => <li key={item.id}>{item.title} <small className={s.dim}>{item.reason}</small></li>)}</ul></details>}
      {preview!.warnings.length > 0 && <details><summary>Notes about these postings</summary><ul>{preview!.warnings.slice(0, 20).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
    </>}
    <form className={s.review} action={loadPostings}>
      <input type="hidden" name="n" value={n} />
      <div className={s.foot}>
        <Link className={s.plain} href="/quality?add=headcount&get=1">Get what changed</Link>
        {preview && <SubmitButton className={`button ${s['big-button']}`} busy="Starting…">{n > 0 ? `Load ${number(n)} ${n === 1 ? 'posting' : 'postings'}` : 'Load the changes'}</SubmitButton>}
      </div>
    </form>
  </section>;
}

function Quality({ quality }: { quality: SourceQuality }) {
  const share = (part: number) => `${Math.round((100 * part) / quality.jobs)}%`;
  const rows: [string, string, string][] = [
    ['With text', share(quality.text), 'without it the AI has nothing to read'],
    ['With a publication date', share(quality.published), 'the others use the day the source first saw them'],
    ['With a canton', share(quality.place), 'the others count as “no location”'],
    ['With a level', share(quality.level), 'from the title, then from the AI reading'],
    ['With a language', share(quality.language), 'from the AI reading'],
    ['Closed', number(quality.closed), 'no longer listed; still counted in the period it was posted'],
    ['Repeats within the source', number(quality.repeated), 'counted once'],
    ['Already had from another source', number(quality.linked), 'counted once'],
    ['Not IT after the AI reading', number(quality.not_it), 'left out'],
    ...quality.left_out.map((item): [string, string, string] => [`Left out: ${reasonLabels[item.reason as keyof typeof reasonLabels] ?? item.reason}`, number(item.jobs), 'marked employer']),
  ];
  return <Panel title="The quality of the loaded data" info="All Headcount Labs jobs stored so far. Check single postings on the Quality tab.">
    <p>{number(quality.jobs)} stored, {number(quality.counted)} counted on the market pages. <Link className="text-link" href="/quality?tab=quality">Check postings</Link></p>
    <div className="table-scroll"><table><tbody>{rows.map(([label, value, note]) => <tr key={label}><td>{label}</td><td>{value}</td><td><small>{note}</small></td></tr>)}</tbody></table></div>
    <p><small>{HEADCOUNT_ATTRIBUTION}</small></p>
  </Panel>;
}

function MarkForm({ name, reason, active, label }: { name: string; reason: string; active: boolean; label: string }) {
  return <form action={markEmployer}>
    <input type="hidden" name="name" value={name} />
    <input type="hidden" name="reason" value={reason} />
    <input type="hidden" name="active" value={active ? '1' : '0'} />
    <SubmitButton className={s.plain} busy="Saving…">{label}</SubmitButton>
  </form>;
}

async function Marks({ db }: { db: Connection }) {
  const marks = await listMarks(db);
  const candidates = await markCandidates(db);
  return <div id="marks"><Panel title="Employers left out" info="Resellers of remote jobs and suspicious employers. Their jobs are marked, never deleted; “Count again” brings them back.">
    {marks.length === 0 ? <p className="empty">No employer is left out.</p> : <ul className={s.marks}>{marks.map(mark => <li key={mark.name}>
      <span><b>{mark.name}</b> <small>{reasonLabels[mark.reason]} · {number(mark.waiting)} downloaded{mark.jobs > 0 && `, ${number(mark.jobs)} stored jobs left out`}</small></span>
      <MarkForm name={mark.name} reason={mark.reason} active={false} label="Count again" />
    </li>)}</ul>}
    {candidates.length > 0 && <>
      <p><b>Worth a look:</b> several postings, mostly remote and naming many countries.</p>
      <ul className={s.marks}>{candidates.map(row => <li key={row.name}>
        <span><b>{row.name}</b> <small>{number(row.postings)} postings, {number(row.remote)} remote across countries</small></span>
        <MarkForm name={row.name} reason="reseller" active label="Leave out" />
      </li>)}</ul>
    </>}
    <details><summary>Leave out another employer</summary>
      <form className={s.upload} action={markEmployer}>
        <input type="hidden" name="active" value="1" />
        <label>Employer <input name="name" required maxLength={200} /></label>
        <label>Reason <select name="reason">{exclusionReasons.map(reason => <option key={reason} value={reason}>{reasonLabels[reason]}</option>)}</select></label>
        <button className="quiet">Leave out</button>
      </form>
    </details>
  </Panel></div>;
}
