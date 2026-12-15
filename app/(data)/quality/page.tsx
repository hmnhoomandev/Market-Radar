// The data page (docs/quality-page-plan.md): a tab about where the postings come from and how to add new ones, and a
// tab about how far to trust them. Guests see the checks of the demo data only.

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { readTask, runningTask, TASK_LABELS, type TaskView } from '../../../lib/pipeline/tasks';
import { Waiting } from './waiting';
import s from './quality.module.css';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { currentDataset } from '../../../lib/data/dataset';
import { database, databaseEnabled } from '../../../lib/data/db';
import { one, type Query } from '../../../lib/query';
import { number } from '../../../lib/format';
import { jobSummary } from '../../../lib/pipeline/status';
import { postingGaps } from '../../../lib/metrics/insights';
import { attentionKinds, qualitySummary, uncheckedSource } from '../../../lib/pipeline/quality';
import { QualityTab } from './quality-tab';
import { CheckPosting, CheckResult } from './check';
import { LoadHistory, SourceCards } from './sources';
import { AddData, ReviewUpload } from './upload';
import { AllDone, ChooseSource, FlowSteps, HowItWorks, NextStepCard } from './flow';
import { nextStep } from '../../../lib/pipeline/next-step';
import { aiState } from '../../../lib/pipeline/ai-run';
import { configuredModel } from '../../../lib/ai/openrouter';
import { readUpload } from '../../../lib/pipeline/uploads';
import { reviewFile } from '../../../lib/pipeline/upload-review';
import { techmapLoadedThrough, waitingFetches } from '../../../lib/pipeline/techmap-pull';
import { quotaResetAt, requestsLeft, TECHMAP_MONTHLY_REQUESTS, TECHMAP_SOURCE } from '../../../lib/sources/techmap/client';
import { zurichDate } from '../../../lib/pipeline/rules/flags';
import { TechmapDialog } from './techmap';
import { HeadcountStep } from './headcount';
import { sourceName, sourcesOverview } from '../../../lib/pipeline/sources';
import { inboxSummary } from '../../../lib/pipeline/headcount-load';
import { headcountUsage } from '../../../lib/sources/headcountlabs/client';
import { HEADCOUNT_SOURCE } from '../../../lib/sources/headcountlabs/adapter';
import { ReadWithAi } from './ai';

export const metadata = { title: 'Data Sources and Quality · Market Radar' };

export default async function Data({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { staff, db: dataset, kind } = await currentDataset();
  if (kind === 'demo') {
    const [jobs, gaps] = dataset ? await Promise.all([jobSummary(dataset), postingGaps(dataset)]) : [null, null];
    return <>
      <PageHead title="Data Sources and Quality" data info="Coverage and missing values in the synthetic postings shown in this demo." />
      <Panel title="Demo dataset checks">
        {jobs && gaps ? <div className="metrics">
          <div className="metric"><span>Postings loaded</span><strong>{number(jobs.jobs)}</strong></div>
          <div className="metric"><span>IT postings counted</span><strong>{number(jobs.universe)}</strong></div>
          <div className="metric"><span>Beginner eligibility unstated</span><strong>{number(gaps.entryUnclear)}</strong><small>Of {number(gaps.jobs)} counted postings</small></div>
          <div className="metric"><span>Language requirement unstated</span><strong>{number(gaps.noLanguage)}</strong><small>Of {number(gaps.jobs)} counted postings</small></div>
        </div> : <p>The demo dataset is temporarily unavailable.</p>}
      </Panel>
    </>;
  }
  const role = staff?.role;
  const editor = role === 'editor';
  const error = one(query, 'error');
  const done = one(query, 'done');
  const list = attentionKinds.find(item => item === one(query, 'list')) ?? null;
  const tab = list || one(query, 'tab') === 'quality' ? 'quality' : 'sources';
  const db = role && databaseEnabled() ? await database() : null;
  const summary = db ? await qualitySummary(db) : null;
  // A check of postings, like a step of adding data, takes the whole page.
  const check = one(query, 'check');
  const ids = (one(query, 'ids') ?? '').split(',').filter(Boolean).slice(0, 20);
  const checking = editor && tab === 'quality' && ids.length > 0 && (check === 'random' || check === 'doubtful' || check === 'search') ? check : null;
  const result = editor && tab === 'quality' && ids.length > 0 && done === 'check';
  const uploadId = one(query, 'upload');
  const upload = editor && uploadId && db ? await readUpload(db, uploadId) : null;
  // A step of adding data takes the whole page: no tabs, cards or history (docs/guided-data-plan.md §3).
  const taskId = one(query, 'task');
  const task = editor && taskId && db ? await readTask(db, taskId) : null;
  const step = !editor || tab === 'quality' ? null : task ? 'task' : upload ? 'check' : one(query, 'add') || (done === 'loaded' ? 'ai' : null);

  return <><PageHead title="Data Sources and Quality" info="Where the job postings come from, how to add new ones, and how far to trust them. This page is about the data, not the market.">
    {step && <Link className={s.plain} href="/quality">Close and go back</Link>}
    {(checking || result) && <Link className={s.plain} href="/quality?tab=quality">Close and go back</Link>}</PageHead>
    {error && <p className="notice" role="alert">{error}</p>}
    {one(query, 'fetched') && <p className="notice" role="status" data-tone="ok">Downloaded {number(Number(one(query, 'fetched')) || 0)} postings with {number(Number(one(query, 'requests')) || 0)} requests.</p>}
    {done === 'loaded' && <p className="notice" role="status" data-tone="ok">Loaded {number(Number(one(query, 'n')) || 0)} new jobs from {sourceName(one(query, 'source') ?? '')}.</p>}
    {done === 'catalogues' && <p className="notice" role="status" data-tone="ok">Catalogues loaded from config/.</p>}
    {done === 'esco-started' && <p className="notice" role="status" data-tone="ok">ESCO sync started. It takes about 30 minutes; reload this page to follow it.</p>}
    {!db && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {db && summary && <>
      {!step && !checking && !result && <nav className={s.tabs} aria-label="Data views">
        <Link href="/quality" aria-current={tab === 'sources' ? 'page' : undefined}>Sources</Link>
        <Link href="/quality?tab=quality" aria-current={tab === 'quality' ? 'page' : undefined}>Quality
          {summary.attention.total > 0 && <span title="Items that need a look">{number(summary.attention.total)}</span>}</Link>
      </nav>}
      {checking ? <CheckPosting db={db} mode={checking} ids={ids} at={Math.max(0, Number(one(query, 'at')) || 0)} />
        : result ? <CheckResult db={db} ids={ids} reviewer={staff!.id} />
        : tab === 'quality'
        ? <QualityTab db={db} summary={summary} list={list} editor={editor} synced={done === 'catalogues' || done === 'esco-started'} query={query} />
        : task ? <Running task={task} />
          : step ? <Step db={db} step={step} upload={upload} query={query} />
          : <Home db={db} editor={editor} />}
    </>}
  </>;
}

/** What the TechMap steps hold: the choice in the URL, otherwise from the last day loaded (or three months) until today. */
function techmapChoice(query: Query, loadedThrough: string | null) {
  const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
  const total = one(query, 'total');
  return {
    since: day(one(query, 'since')) ?? loadedThrough ?? zurichDate(new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)),
    until: day(one(query, 'until')) ?? zurichDate(new Date()),
    level: one(query, 'level') === 'all' ? 'all' as const : 'beginner' as const,
    total: total && /^\d+$/.test(total) ? Number(total) : null,
  };
}

type Db = Awaited<ReturnType<typeof database>>;

/** One step of adding data. */
async function Step({ db, step, upload, query }: { db: Db; step: string; upload: Awaited<ReturnType<typeof readUpload>>; query: Query }) {
  if (upload) return <ReviewUpload upload={upload} review={await reviewFile(db, upload)} />;
  const source = one(query, 'source');
  if (step === 'file') {
    const known = (await sourcesOverview(db)).sources.map(row => ({ source: row.source, name: row.name }));
    return <AddData key={source ?? ''} source={source} known={known} />;
  }
  if (step === 'techmap') {
    const loadedThrough = await techmapLoadedThrough(db);
    const choice = techmapChoice(query, loadedThrough);
    return <TechmapDialog key={JSON.stringify(choice)} choice={choice} left={await requestsLeft(db, TECHMAP_SOURCE, TECHMAP_MONTHLY_REQUESTS)}
      hasKey={Boolean(process.env.RAPIDAPI_KEY)} loadedThrough={loadedThrough} />;
  }
  if (step === 'ai') {
    const loaded = one(query, 'done') === 'loaded' ? Number(one(query, 'n')) || 0 : null;
    return <>
      <FlowSteps kind={!source || source === TECHMAP_SOURCE ? 'techmap' : source === HEADCOUNT_SOURCE ? 'headcount' : 'file'} at={4} />
      <ReadWithAi db={db} editor source={source || undefined} done={<AllDone loaded={loaded} />} />
    </>;
  }
  if (step === 'headcount') return <HeadcountStep db={db} size={one(query, 'n')} again={one(query, 'get') === '1'} />;
  return <ChooseSource />;
}

/** The step a background task belongs to. */
function Running({ task }: { task: TaskView }) {
  if (task.status === 'ok' && task.href) redirect(task.href);
  const headcount = task.retry.includes('headcount');
  return <>
    <FlowSteps kind={headcount ? 'headcount' : 'techmap'} at={task.kind === 'fetch' ? (headcount ? 1 : 2) : task.kind === 'load' ? 3 : 4} />
    <Waiting key={task.id} initial={task} />
  </>;
}

async function Home({ db, editor }: { db: Db; editor: boolean }) {
  const overview = await sourcesOverview(db);
  const waiting = await waitingFetches(db);
  const loadedThrough = await techmapLoadedThrough(db);
  const inbox = await inboxSummary(db);
  let next = null;
  if (editor) {
    const task = await runningTask(db);
    const { estimate, running } = await aiState(db, configuredModel());
    const unchecked = await uncheckedSource(db);
    next = nextStep({
      running: task ? { id: task.id, label: TASK_LABELS[task.kind] } : running ? { id: null, label: 'AI reading' } : null,
      waiting: waiting[0] ?? null,
      unread: { texts: estimate.to_read, usd: estimate.estimated_usd },
      unchecked: unchecked && (overview.sources.find(row => row.source === unchecked)?.name ?? unchecked),
      loadedThrough,
      trial: inbox.loaded === 0 && inbox.waiting > 0 ? inbox.waiting : null,
    });
  }
  return <>
    {next && <NextStepCard step={next} />}
    <SourceCards sources={overview.sources} editor={editor} techmap={{
      left: await requestsLeft(db, TECHMAP_SOURCE, TECHMAP_MONTHLY_REQUESTS), resetAt: await quotaResetAt(db, TECHMAP_SOURCE),
      loadedThrough, today: zurichDate(new Date()), waiting,
    }} headcount={{ waiting: inbox.waiting, recordsLeft: (await headcountUsage(db)).recordsLeft }} />
    <HowItWorks />
    <LoadHistory loads={overview.loads} />
  </>;
}
