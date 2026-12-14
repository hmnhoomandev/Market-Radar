// The Quality tab (docs/quality-page-plan.md): how many stored jobs the market pages use and why not the others, three
// questions about them, what a person can act on, and the technical details folded away. Every figure appears once.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { dayLabel, number, shortMonth } from '../../../lib/format';
import type { Connection } from '../../../lib/data/db';
import { jobPath } from '../../../lib/metrics/jobs';
import { evaluateSpotChecks, type Evaluation } from '../../../lib/pipeline/evaluate';
import { attentionKinds, attentionList, type AttentionKind, type QualitySummary } from '../../../lib/pipeline/quality';
import { recentRuns } from '../../../lib/pipeline/runs';
import { enrichmentStatus, jobSummary, openIssues, tagCoverage } from '../../../lib/pipeline/status';
import { taxonomyStatus } from '../../../lib/taxonomy/status';
import { Fold, pooled, Technical } from './details';

const percent = (value: number) => `${Math.round(100 * value)}%`;
const listHref = (kind: AttentionKind) => `/quality?tab=quality&list=${kind}#details`;
const listNames: Record<AttentionKind, string> = {
  contradictions: 'Contradicting values', tags: 'Tags without a concept', ai: 'AI answers', matches: 'Possible repeats',
};

function Used({ summary }: { summary: QualitySummary }) {
  const { left_out: out } = summary;
  const parts = [
    { label: 'Used', jobs: summary.used, tone: 'used' },
    { label: 'Left out: not IT', jobs: out.not_it, tone: 'grey' },
    { label: 'Left out: posted twice', jobs: out.repeated, tone: 'amber' },
    { label: 'Left out: removed by the source', jobs: out.removed, tone: 'dark' },
  ].filter(part => part.tone === 'used' || part.jobs > 0);
  return <Panel title="How many jobs the market pages use"
    info="The market pages count IT postings that are not a repeat of another one and were not removed by their source. A job left out stays stored."
    tools={summary.as_of && <span className={s.panelNote}>Data as of {dayLabel(summary.as_of)}</span>}>
    <p className={s.big}>{number(summary.used)} <small>of {number(summary.stored)} stored</small></p>
    <div className={s.stack} aria-hidden="true">{parts.map(part => <i key={part.label} data-tone={part.tone} style={{ flexGrow: part.jobs }} />)}</div>
    <ul className={s.legend}>{parts.map(part => <li key={part.label}><span data-tone={part.tone} />{part.label}<b>{number(part.jobs)}</b></li>)}</ul>
  </Panel>;
}

function Question({ title, value, share, children }: { title: string; value: string; share: number | null; children: ReactNode }) {
  return <Panel title={title} className={s.question}>
    <p className={s.big}>{value}</p>
    <div className={s.note}>{children}</div>
    {share !== null && <div className={s.meter} aria-hidden="true"><i style={{ width: percent(share) }} /></div>}
  </Panel>;
}

function Questions({ summary, evaluation }: { summary: QualitySummary; evaluation: Evaluation }) {
  const ai = pooled(evaluation, 'ai');
  const source = pooled(evaluation, 'source');
  const complete = summary.completeness;
  const mean = complete && (complete.place + complete.text + complete.workload + complete.level) / 4;
  const fresh = summary.used ? summary.posted_in_year / summary.used : null;
  const most = Math.max(1, ...summary.months.map(month => month.jobs));
  const right = ai.judged ? ai.right / ai.judged : null;
  return <div className={s.trio}>
    <Question title="Is the AI right?" value={right === null ? '—' : percent(right)} share={right}>
      {right === null ? <>Not measured yet. </> : <>of values on {number(evaluation.reviewed_jobs)} postings checked by hand
        {source.judged > 0 && <> (the source: {percent(source.right / source.judged)})</>}. A small check. </>}
      <Link className="text-link" href="/review">Check postings</Link>
    </Question>
    <Question title="Is the information complete?" value={mean === null ? '—' : percent(mean)} share={mean}>
      {complete ? <>average of the used jobs with a place ({percent(complete.place)}), a text ({percent(complete.text)}), a workload ({percent(complete.workload)}) and a level ({percent(complete.level)}).</> : 'No jobs yet.'}
    </Question>
    <Question title="How fresh is it?" value={fresh === null ? '—' : percent(fresh)} share={null}>
      of the used jobs were posted in {summary.year}, month by month:
      <ol className={s.months}>{summary.months.map(month => <li key={month.month} title={`${shortMonth(month.month)} ${summary.year}: ${number(month.jobs)}`}>
        <i style={{ height: `${(100 * month.jobs) / most}%` }} /><span>{shortMonth(month.month).charAt(0)}</span></li>)}</ol>
    </Question>
  </div>;
}

function Attention({ summary }: { summary: QualitySummary }) {
  const { attention } = summary;
  const rows: [AttentionKind, number, ReactNode][] = [
    ['contradictions', attention.contradictions, <>postings with contradicting values <small>e.g. entry level and 3+ years</small></>],
    ['tags', attention.tags, <>tags without a concept</>],
    ['ai', attention.ai, <>AI answers that failed a check or are missing {attention.unread > 0 && <small><Link href="/quality?add=ai">{number(attention.unread)} not read yet</Link></small>}</>],
    ['matches', attention.matches, <>postings that may repeat one from another source</>],
  ];
  const open = rows.filter(([, count]) => count > 0);
  return <Panel title="Needs your attention">
    {open.length === 0 ? <p className="empty">Nothing needs a look.</p> : <ul className={s.rows}>
      {open.map(([kind, count, text]) => <li key={kind}><span><b>{number(count)}</b> {text}</span><Link href={listHref(kind)}>Show →</Link></li>)}
    </ul>}
  </Panel>;
}

async function Lists({ db, list }: { db: Connection; list: AttentionKind }) {
  const rows = await attentionList(db, list);
  return <>
    <nav className={s.chipNav} aria-label="Lists">
      {attentionKinds.map(kind => <Link key={kind} href={listHref(kind)} scroll={false} prefetch={false} aria-current={kind === list ? 'true' : undefined}>{listNames[kind]}</Link>)}
    </nav>
    {rows.length === 0 ? <p className="empty">Nothing here.</p> : <ul className={s.list}>
      {rows.map((row, index) => <li key={index}>
        {row.job_id ? <Link href={jobPath(row.job_id)} prefetch={false}>{row.title}</Link> : <b>{row.title}</b>}<small>{row.note}</small>
      </li>)}
    </ul>}
  </>;
}

export async function QualityTab({ db, summary, list, editor, synced }: {
  db: Connection; summary: QualitySummary; list: AttentionKind | null; editor: boolean; synced: boolean;
}) {
  const data = {
    status: await taxonomyStatus(db), runs: await recentRuns(db, 15), jobs: await jobSummary(db), tags: await tagCoverage(db),
    enrichment: await enrichmentStatus(db), evaluation: await evaluateSpotChecks(db), issues: await openIssues(db),
  };
  return <>
    <Used summary={summary} />
    <Questions summary={summary} evaluation={data.evaluation} />
    <Attention summary={summary} />
    <section id="details">
      <h2 className={s.sections}>Details</h2>
      {/* The key opens the list anew when a "Show" link picks one, also after it was closed by hand. */}
      <Fold key={`list:${list}`} title="Contradicting values, tags, failed AI checks" note="the lists behind “Needs your attention”" open={list !== null}>
        <Lists db={db} list={list ?? 'contradictions'} />
      </Fold>
      <Fold title="How the numbers are calculated" note="AI accuracy, tag mapping, catalogues, technical runs" open={synced}>
        <Technical data={data} editor={editor} open={synced} />
      </Fold>
    </section>
  </>;
}
