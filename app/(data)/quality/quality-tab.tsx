// The Quality tab (docs/quality-page-plan.md, docs/guided-data-plan.md §5): how many stored jobs the market pages use,
// whether the AI is right, how complete the postings are; everything else folded under "Details".

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { Icon } from '../../components/icons';
import { dayLabel, number } from '../../../lib/format';
import type { Connection } from '../../../lib/data/db';
import { jobPath } from '../../../lib/metrics/jobs';
import { evaluateSpotChecks } from '../../../lib/pipeline/evaluate';
import { attentionKinds, attentionList, uncheckedSource, type AttentionKind, type QualitySummary } from '../../../lib/pipeline/quality';
import { recentRuns } from '../../../lib/pipeline/runs';
import { enrichmentStatus, jobSummary, openIssues, tagCoverage } from '../../../lib/pipeline/status';
import { taxonomyStatus } from '../../../lib/taxonomy/status';
import { Fold, Technical } from './details';
import { startCheck } from './check-actions';
import { fieldLabels } from './check';
import { SubmitButton } from './submit';
import { sourcesOverview } from '../../../lib/pipeline/sources';
import { CHECK_SIZE, checkScore, PERCENT_FROM, searchPostings, type Score } from '../../../lib/pipeline/spot-check';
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
  return <Panel title="Jobs the market pages use"
    info="IT postings, without repeats, removed ones and marked employers. Nothing is deleted."
    tools={summary.as_of && <span className={s.panelNote}>Data as of {dayLabel(summary.as_of)}</span>}>
    <p className={s.big}>{number(summary.used)} <small>of {number(summary.stored)} stored</small></p>
    <div className={s.stack} aria-hidden="true">{parts.map(part => <i key={part.label} data-tone={part.tone} style={{ flexGrow: part.jobs }} />)}</div>
    <ul className={s.legend}>{parts.map(part => <li key={part.label}><span data-tone={part.tone} />{part.label}<b>{number(part.jobs)}</b></li>)}</ul>
  </Panel>;
}

/** How complete the counted postings are, field by field; the weakest one stands out. */
function Filled({ summary }: { summary: QualitySummary }) {
  const complete = summary.completeness;
  const parts = complete ? [['Text', complete.text], ['Level', complete.level], ['Place', complete.place], ['Workload', complete.workload]] as const : [];
  const lowest = parts.length ? Math.min(...parts.map(([, value]) => value)) : null;
  return <Panel title="Filled in" info="Share of the counted postings that state each value.">
    {complete ? <ul className={s.fill}>{parts.map(([label, value]) => <li key={label} data-weak={value === lowest && value < 1 ? true : undefined}>{label} <b>{percent(value)}</b></li>)}</ul>
      : <p className="empty">No jobs yet.</p>}
  </Panel>;
}

const modes = [
  ['random', 'Random', 'A fair test. Only these count for the score.'],
  ['doubtful', 'Doubtful', 'Where errors are likely.'],
  ['search', 'I search', 'By title or employer.'],
] as const;

/** Choose which postings to open. */
async function Look({ db, sources, words, mode, open }: { db: Connection; sources: { source: string; name: string }[]; words: { q: string; source: string } | null; mode: string; open: boolean }) {
  const found = words ? await searchPostings(db, words.q, words.source || null) : [];
  const [choice, , explained] = modes.find(item => item[0] === mode) ?? modes[0];
  return <Fold title="Look for yourself" note="open any posting and compare" open={open}>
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
  </Fold>;
}

/** Is the AI right: the score of the random checks, and the one button that adds to it. */
function AiCheck({ score, unchecked, editor }: { score: Score; unchecked: { source: string; name: string } | null; editor: boolean }) {
  const right = score.values ? score.right / score.values : null;
  const fair = score.postings >= PERCENT_FROM;
  return <section className={`panel ${s.next}`} aria-label="Is the AI right?">
    <div>
      <h2>Is the AI right?</h2>
      <p>{right === null ? 'Not checked yet.' : <>{fair ? `${percent(right)} of values right` : `${score.right} of ${score.values} values right`} on {number(score.postings)} random {score.postings === 1 ? 'posting' : 'postings'}.
        {score.weakest && <> Weakest: {fieldLabels[score.weakest.field].toLowerCase()}.</>}</>}
        {right !== null && unchecked && <> {unchecked.name} is not checked yet.</>}</p>
    </div>
    {editor && <form action={startCheck}>
      <input type="hidden" name="mode" value={unchecked || !fair ? 'random' : 'doubtful'} />
      {unchecked && <input type="hidden" name="source" value={unchecked.source} />}
      <SubmitButton className={`button ${s['big-button']}`} busy="Choosing…">Check {CHECK_SIZE} postings</SubmitButton>
    </form>}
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
  const q = one(query, 'q')?.trim();
  const mode = one(query, 'mode');
  return <>
    <Used summary={summary} />
    <AiCheck score={score} unchecked={sources.find(row => row.source === unchecked) ?? null} editor={editor} />
    <Filled summary={summary} />
    {/* The key opens it anew when a link inside picks a list or a way to look, also after it was closed by hand. */}
    <details key={`details:${list}:${mode ?? ''}${q ?? ''}`} id="details" className={s.details} open={list !== null || Boolean(q || mode) || synced}>
      <summary><Icon name="chevron" size={16} className={s.chevron} />Details</summary>
      {editor && <Look key={`look:${mode ?? ''}${q ?? ''}`} open={Boolean(q || mode)} db={db} sources={sources} mode={q ? 'search' : mode ?? 'random'} words={q ? { q, source: one(query, 'source') ?? '' } : null} />}
      <Attention summary={summary} />
      <Fold key={`list:${list}`} title="Problem lists" note="behind “Needs your attention”" open={list !== null}>
        <Lists db={db} list={list ?? 'contradictions'} />
      </Fold>
      <Fold title="How the numbers are calculated" note="technical details" open={synced}>
        <Technical data={data} editor={editor} open={synced} />
      </Fold>
    </details>
  </>;
}
