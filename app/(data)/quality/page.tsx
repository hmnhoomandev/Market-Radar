// The data page (docs/quality-page-plan.md): a tab about where the postings come from and how to add new ones, and a
// tab about how far to trust them. Guests see the checks of the demo data only.

import Link from 'next/link';
import s from './quality.module.css';
import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { currentDataset } from '../../../lib/data/dataset';
import { database, databaseEnabled } from '../../../lib/data/db';
import { one, type Query } from '../../../lib/query';
import { number } from '../../../lib/format';
import { jobSummary } from '../../../lib/pipeline/status';
import { postingGaps } from '../../../lib/metrics/insights';
import { attentionKinds, qualitySummary } from '../../../lib/pipeline/quality';
import { QualityTab } from './quality-tab';
import { LoadHistory, SourceCards } from './sources';
import { AddData, ReviewUpload } from './upload';
import { readUpload } from '../../../lib/pipeline/uploads';
import { reviewFile } from '../../../lib/pipeline/upload-review';
import { sourcesOverview } from '../../../lib/pipeline/sources';
import { techmapLoadedThrough, waitingFetches } from '../../../lib/pipeline/techmap-pull';
import { requestsLeft, TECHMAP_MONTHLY_REQUESTS, TECHMAP_SOURCE } from '../../../lib/sources/techmap/client';
import { zurichDate } from '../../../lib/pipeline/rules/flags';
import { TechmapDialog } from './techmap';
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

  return <><PageHead title="Data Sources and Quality" info="Where the job postings come from, how to add new ones, and how far to trust them. This page is about the data, not the market.">
    {role && <Link className="button" href="/review">Check postings</Link>}</PageHead>
    {error && <p className="notice" role="alert">{error}</p>}
    {one(query, 'fetched') && <p className="notice" role="status" data-tone="ok">Fetched {number(Number(one(query, 'fetched')) || 0)} postings with {number(Number(one(query, 'requests')) || 0)} requests. Check them, then load.</p>}
    {done === 'loaded' && <p className="notice" role="status" data-tone="ok">Loaded {number(Number(one(query, 'n')) || 0)} new jobs from {one(query, 'source')}. <a className="text-link" href="#ai">Read them with AI</a> to complete them.</p>}
    {done === 'catalogues' && <p className="notice" role="status" data-tone="ok">Catalogues loaded from config/.</p>}
    {done === 'esco-started' && <p className="notice" role="status" data-tone="ok">ESCO sync started. It takes about 30 minutes; reload this page to follow it.</p>}
    {!db && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {db && summary && <>
      <nav className={s.tabs} aria-label="Data views">
        <Link href="/quality" aria-current={tab === 'sources' ? 'page' : undefined}>Sources</Link>
        <Link href="/quality?tab=quality" aria-current={tab === 'quality' ? 'page' : undefined}>Quality
          {summary.attention.total > 0 && <span title="Items that need a look">{number(summary.attention.total)}</span>}</Link>
      </nav>
      {tab === 'quality'
        ? <QualityTab db={db} summary={summary} list={list} editor={editor} synced={done === 'catalogues' || done === 'esco-started'} />
        : <SourcesTab db={db} editor={editor} query={query} />}
    </>}
  </>;
}

/** What the TechMap dialog holds: the choice in the URL, otherwise the last three months, from where loading stopped. */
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

async function SourcesTab({ db, editor, query }: { db: Awaited<ReturnType<typeof database>>; editor: boolean; query: Query }) {
  const uploadId = one(query, 'upload');
  const add = one(query, 'add');
  const source = one(query, 'source');
  const overview = await sourcesOverview(db);
  const upload = editor && uploadId ? await readUpload(db, uploadId) : null;
  const left = await requestsLeft(db, TECHMAP_SOURCE, TECHMAP_MONTHLY_REQUESTS);
  const loadedThrough = await techmapLoadedThrough(db);
  const choice = techmapChoice(query, loadedThrough);
  return <>
    <SourceCards sources={overview.sources} editor={editor} techmap={{ left, waiting: await waitingFetches(db) }} />
    {editor && upload && <ReviewUpload upload={upload} review={await reviewFile(db, upload)} />}
    {editor && !upload && add === 'file' && <AddData key={source ?? ''} source={source} known={overview.sources.map(row => ({ source: row.source, name: row.name }))} />}
    {editor && !upload && add === 'techmap' && <TechmapDialog key={JSON.stringify(choice)} choice={choice} left={left} hasKey={Boolean(process.env.RAPIDAPI_KEY)} loadedThrough={loadedThrough} />}
    {!upload && <ReadWithAi db={db} editor={editor} />}
    <LoadHistory loads={overview.loads} />
  </>;
}
