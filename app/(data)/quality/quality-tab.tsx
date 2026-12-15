// The Quality tab (docs/quality-page-plan.md, docs/guided-data-plan.md §5): what to check next, three questions about the
// data, postings to open and check by eye, how many stored jobs the market pages use, what a person can act on, and the
// technical details folded away.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { dayLabel, number, shortMonth } from '../../../lib/format';
import type { Connection } from '../../../lib/data/db';
import { jobPath } from '../../../lib/metrics/jobs';
import { evaluateSpotChecks, type Evaluation } from '../../../lib/pipeline/evaluate';
import { attentionKinds, attentionList, uncheckedSource, type AttentionKind, type QualitySummary } from '../../../lib/pipeline/quality';
import { recentRuns } from '../../../lib/pipeline/runs';
import { enrichmentStatus, jobSummary, openIssues, tagCoverage } from '../../../lib/pipeline/status';
import { taxonomyStatus } from '../../../lib/taxonomy/status';
import { Fold, pooled, Technical } from './details';
import { startCheck } from './check-actions';
import { fieldLabels } from './check';
import { SubmitButton } from './submit';
import { missingDays } from '../../../lib/pipeline/next-step';
import { zurichDate } from '../../../lib/pipeline/rules/flags';
import { sourcesOverview } from '../../../lib/pipeline/sources';
import { CHECK_SIZE, checkScore, PERCENT_FROM, searchPostings, type Score } from '../../../lib/pipeline/spot-check';
import { techmapLoadedThrough } from '../../../lib/pipeline/techmap-pull';
import { one, type Query } from '../../../lib/query';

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
    { label: 'Left out: marked employer', jobs: out.marked, tone: 'marked' },
  ].filter(part => part.tone === 'used' || part.jobs > 0);
  return <Panel title="How many jobs the market pages use"
    info="The market pages count IT postings that are not a repeat of another one were not removed by their source and do not come from a marked employer (a reseller, a suspicious one). A job left out stays stored."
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

type QuestionData = { summary: QualitySummary; score: Score; first: Evaluation; gap: ReturnType<typeof missingDays> };

/** Is the AI right, is the information complete, is it fresh. */
function Questions({ summary, score, first, gap }: QuestionData) {
  const complete = summary.completeness;
  const parts = complete ? [['Text', complete.text], ['Level', complete.level], ['Place', complete.place], ['Workload', complete.workload]] as const : [];
  const lowest = parts.length ? Math.min(...parts.map(([, value]) => value)) : null;
  const fresh = summary.used ? summary.posted_in_year / summary.used : null;
  const most = Math.max(1, ...summary.months.map(month => month.jobs));
  const right = score.values ? score.right / score.values : null;
  const sure = score.postings >= PERCENT_FROM;
  const hard = pooled(first, 'ai');
  return <div className={s.trio}>
    <Question title="Is the AI right?" value={right === null ? '—' : sure ? percent(right) : `${score.right} of ${score.values}`} share={right}>
      {right === null ? <>Not checked at random yet. </> : <>{sure ? 'of values right' : 'values right'} on {number(score.postings)} {score.postings === 1 ? 'posting' : 'postings'} chosen at random.
        {score.weakest && <> Weakest: {fieldLabels[score.weakest.field].toLowerCase()} ({score.weakest.right} of {score.weakest.values}).</>} </>}
      {hard.judged > 0 && <>The first check, on {number(first.reviewed_jobs)} postings picked to be hard: {percent(hard.right / hard.judged)}.</>}
    </Question>
    <Question title="Is the information complete?" value={lowest === null ? '—' : lowest > 0.9 ? 'Yes' : lowest > 0.5 ? 'Mostly' : 'Partly'} share={null}>
      {complete ? <ul className={s.fill}>{parts.map(([label, value]) => <li key={label} data-weak={value === lowest && value < 1 ? true : undefined}><span>{label}</span><b>{percent(value)}</b></li>)}</ul> : 'No jobs yet.'}
    </Question>
    <Question title="How fresh is it?" value={gap ? 'Gap' : fresh === null ? '—' : percent(fresh)} share={null}>
      {gap ? <>TechMap is missing {dayLabel(gap.from)} to {dayLabel(gap.to)}. </> : <>of the used jobs were posted in {summary.year}. </>}
      Used jobs by month of {summary.year}:
      <ol className={s.months}>{summary.months.map(month => <li key={month.month} title={`${shortMonth(month.month)} ${summary.year}: ${number(month.jobs)}`}>
        <i style={{ height: `${(100 * month.jobs) / most}%` }} /><span>{shortMonth(month.month).charAt(0)}</span></li>)}</ol>
    </Question>
  </div>;
}

const modes = [
  ['random', 'Random', 'A fair test: you answer first, then see what the AI said. Only these checks count for the score.'],
  ['doubtful', 'Doubtful', 'Postings where the AI and the source disagree, or a check failed. For finding errors.'],
  ['search', 'I search', 'Pick a posting by its title or employer.'],
] as const;

/** Choose which postings to open. */
async function Look({ db, sources, words, mode }: { db: Connection; sources: { source: string; name: string }[]; words: { q: string; source: string } | null; mode: string }) {
  const found = words ? await searchPostings(db, words.q, words.source || null) : [];
  const [choice, , explained] = modes.find(item => item[0] === mode) ?? modes[0];
  return <Panel title="Look for yourself" id="look">
    <nav className={s.chipNav} aria-label="Which postings">
      {modes.map(([key, label]) => <Link key={key} href={`/quality?tab=quality&mode=${key}#look`} scroll={false} aria-current={key === choice ? 'true' : undefined}>{label}</Link>)}
    </nav>
    <p className={s.note}>{explained}</p>
    <form key={choice} className={s.upload} action={choice === 'search' ? '/quality' : startCheck}>
      {choice === 'search' ? <>
        <input type="hidden" name="tab" value="quality" />
        <input type="hidden" name="mode" value="search" />
        <label>Title or employer <input name="q" defaultValue={words?.q} required maxLength={80} /></label>
      </> : <input type="hidden" name="mode" value={choice} />}
      <label>From <select name="source" defaultValue={words?.source}><option value="">All sources</option>{sources.map(row => <option key={row.source} value={row.source}>{row.name}</option>)}</select></label>
      <button type="submit" className="button quiet">{choice === 'search' ? 'Search' : `Open ${CHECK_SIZE} postings`}</button>
    </form>
    {words && (found.length === 0 ? <p className="empty">No counted posting matches.</p> : <ul className={s.results}>
      {found.map(row => <li key={row.id}><Link className="text-link" href={`/quality?${new URLSearchParams({ tab: 'quality', check: 'search', ids: row.id })}`}>{row.title}</Link>
        <small>{row.company}{row.checked && ' · checked before'}</small></li>)}
    </ul>)}
  </Panel>;
}

/** The one thing to check now. */
function NextCheck({ score, unchecked }: { score: Score; unchecked: { source: string; name: string } | null }) {
  const fair = score.postings < PERCENT_FROM;
  return <section className={`panel ${s.next}`} aria-label="Your next step">
    <div>
      <p className={s.kicker}>Your next step</p>
      <h2>{unchecked ? `Check the ${unchecked.name} postings with your own eyes` : fair ? 'Check a few more postings' : 'Look at the doubtful ones'}</h2>
      <p>{unchecked ? `Nobody has checked what the AI says about them. ${CHECK_SIZE} postings take about 5 minutes.`
        : fair ? `${number(score.postings)} of ${PERCENT_FROM} postings are checked at random. From ${PERCENT_FROM} on, the score is shown as a percentage.`
          : 'The score has enough postings. These are the ones where an error is most likely.'}</p>
    </div>
    <form action={startCheck}>
      <input type="hidden" name="mode" value={unchecked || fair ? 'random' : 'doubtful'} />
      {unchecked && <input type="hidden" name="source" value={unchecked.source} />}
      <SubmitButton className={`button ${s['big-button']} ${s.halo}`} busy="Choosing…">Check {CHECK_SIZE} postings</SubmitButton>
    </form>
  </section>;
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

export async function QualityTab({ db, summary, list, editor, synced, query }: {
  db: Connection; summary: QualitySummary; list: AttentionKind | null; editor: boolean; synced: boolean; query: Query;
}) {
  const data = {
    status: await taxonomyStatus(db), runs: await recentRuns(db, 15), jobs: await jobSummary(db), tags: await tagCoverage(db),
    enrichment: await enrichmentStatus(db), evaluation: await evaluateSpotChecks(db, 'stratified'), random: await evaluateSpotChecks(db, 'random'),
    issues: await openIssues(db),
  };
  const score = await checkScore(db);
  const sources = (await sourcesOverview(db)).sources.filter(row => row.counted > 0).map(row => ({ source: row.source, name: row.name }));
  const unchecked = await uncheckedSource(db);
  const gap = missingDays(await techmapLoadedThrough(db), zurichDate(new Date()));
  const q = one(query, 'q')?.trim();
  return <>
    {editor && <NextCheck score={score} unchecked={sources.find(row => row.source === unchecked) ?? null} />}
    <Questions summary={summary} score={score} first={data.evaluation} gap={gap} />
    {editor && <Look db={db} sources={sources} mode={q ? 'search' : one(query, 'mode') ?? 'random'} words={q ? { q, source: one(query, 'source') ?? '' } : null} />}
    <Used summary={summary} />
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
