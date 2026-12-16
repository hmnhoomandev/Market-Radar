import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import s from '../jobs.module.css';
import { JobDetailView } from '../detail';
import { DataBadge } from '../../../components/data-badge';
import { Panel } from '../../../components/panel';
import { currentDataset } from '../../../../lib/data/dataset';
import { url, type Query } from '../../../../lib/query';
import { JOBS_PATH, jobDetail } from '../../../../lib/metrics/jobs';

/** One posting on its own page, for sharing; the list's parameters come along so the way back keeps them. */
export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Query> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { kind, db, staff } = await currentDataset();
  if (!staff) redirect('/signin');
  if (!db) return <Panel title={kind === 'demo' ? 'Demo data unavailable' : 'Storage unavailable'}>
    <p className="empty">The postings could not be opened on this server.</p></Panel>;
  const job = await jobDetail(db, decoded(id));
  if (!job) notFound();
  const { job: _selected, ...list } = query;
  return <div className={s.page}>
    <div className="page-head"><Link className={s.crumb} href={url(JOBS_PATH, list)} prefetch={false}>← All jobs</Link>
      <div className="page-actions"><DataBadge /></div></div>
    <JobDetailView job={job} staff={Boolean(staff)} demo={kind === 'demo'} />
  </div>;
}

/** Ids hold a colon, which a link encodes; a segment that is still encoded is decoded once. */
function decoded(id: string) {
  try {
    return id.includes('%') ? decodeURIComponent(id) : id;
  } catch {
    return id;
  }
}
