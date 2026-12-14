import { PageHead } from '../../components/page-head';
import { Panel } from '../../components/panel';
import { Icon } from '../../components/icons';
import { staffSession } from '../../../lib/auth/session';
import { database, databaseEnabled } from '../../../lib/data/db';
import { dayLabel, number } from '../../../lib/format';
import { one, type Query } from '../../../lib/query';
import { listContext, missingStarters, STARTERS, SUPPRESS_BELOW, SUPPRESSED, type ContextRecord, type ContextRow } from '../../../lib/context';
import { addStartersAction, archiveContextAction, publishContextAction } from './actions';
import { defaultPolicy, monitorSettings } from '../../../lib/monitor-settings';
import { Newsroom } from './newsroom';
import { RecordForm } from './record-form';
import s from './policy.module.css';

const INFO = 'Official population statistics and rule changes that shape who comes to Powercoders, next to the job market. '
  + 'Every record links to its official Swiss federal source (admin.ch or ch.ch).';
const done: Record<string, string> = {
  saved: 'Saved. The record waits in “Editorial review” until an editor publishes it.',
  published: 'Published. Everyone signed in now sees the record.',
  archived: 'Archived. The record is off the page; its draft stays in the review list.',
};

/** People & policy (docs/insights-plan.md I11): staff only, because it lives in the real database (R3). */
export default async function Policy({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const session = await staffSession();
  const editor = session?.role === 'editor';
  const editorialRules = editor ? await monitorSettings(await database(), 'policy', defaultPolicy) : undefined;
  const rows = session && databaseEnabled() ? await listContext(await database(), editor) : null;
  if (!session) return <>
    <PageHead title="People & policy" info={INFO} />
    <Newsroom query={query} rules={editorialRules} />
    <div className={s.columns}>
      <Panel title="Population statistics">
        {STARTERS.filter(item => item.category === 'statistic').map(item =>
          <RecordCard key={item.id} record={item.draft} category={item.category} />)}
      </Panel>
      <Panel title="Rule changes">
        {STARTERS.filter(item => item.category === 'regulation').map(item =>
          <RecordCard key={item.id} record={item.draft} category={item.category} />)}
      </Panel>
    </div>
  </>;
  const error = one(query, 'error');
  const result = one(query, 'done');
  const status = done[result] ?? (result.startsWith('starters-')
    ? (result === 'starters-0' ? 'The SEM starter drafts are already there.' : 'The SEM starter drafts were added. Check each against its reference, then publish it.') : undefined);

  const published = (rows ?? []).filter(row => row.published);
  const statistics = published.filter(row => row.category === 'statistic');
  const rules = published.filter(row => row.category === 'regulation');

  return <>
    <PageHead title="People & policy" info={INFO} />
    <Newsroom query={query} rules={editorialRules} />
    {error && <p className="notice" role="alert">{error}</p>}
    {status && <p className="notice" role="status" data-tone="ok">{status}</p>}
    {session && !rows && <Panel title="Storage unavailable"><p className="empty">Configure PostgreSQL or enable the local development database.</p></Panel>}
    {rows && <>
      <div className={s.columns}>
        <Panel title="Population statistics" info="Published counts about the people Powercoders works with, each from an official source.">
          {statistics.length ? <ul className={s.cards}>{statistics.map(row => <li key={row.id}><RecordCard row={row} record={row.published!} category={row.category} /></li>)}</ul>
            : <p className="empty">No population statistic is published yet.{editor ? ' Add one below, or start from the SEM drafts.' : ''}</p>}
        </Panel>
        <Panel title="Rule changes" info="Decisions and rules that change who can work or train in Switzerland, each from an official source.">
          {rules.length ? <ul className={s.cards}>{rules.map(row => <li key={row.id}><RecordCard row={row} record={row.published!} category={row.category} /></li>)}</ul>
            : <p className="empty">No rule change is published yet.{editor ? ' Add one below, or start from the SEM drafts.' : ''}</p>}
        </Panel>
      </div>
      {editor ? <Review rows={rows} /> : <p className={s.note}>Editors add and publish records. Ask an editor if a source is missing.</p>}
    </>}
  </>;
}

const host = (reference: string) => new URL(reference).hostname.replace(/^www\./, '');

/** A count with its unit, or the suppression note. */
function Value({ record }: { record: ContextRecord }) {
  if (record.value === SUPPRESSED) return <span className={s.value}><strong>Fewer than {SUPPRESS_BELOW}</strong> {record.unit} <small>(suppressed)</small></span>;
  return <span className={s.value}><strong>{number(Number(record.value))}</strong> {record.unit}</span>;
}

function RecordCard({ row, record, category }: { row?: ContextRow; record: ContextRecord; category: ContextRow['category'] }) {
  return <article className={s.card}>
    {category === 'statistic' && <Value record={record} />}
    <h3>{record.title}</h3>
    {category === 'statistic' && <p className={s.population}>{record.population}</p>}
    <p className={s.when}>{record.geography} · {record.period}</p>
    <p>{record.explanation}</p>
    <footer>
      <a className="text-link" href={record.reference} target="_blank" rel="noreferrer">Official source: {host(record.reference)}<Icon name="arrow" size={13} className="go" /></a>
      {row?.published_at && <span>Checked by {row.reviewer ?? 'an editor'} · {dayLabel(row.published_at)}</span>}
    </footer>
  </article>;
}

const statusLabel = (row: ContextRow) => row.status === 'review'
  ? (row.published ? 'Published · change in review' : 'In review') : row.status === 'published' ? 'Published' : 'Archived';

/** Editors only: every record with its state; save a change, publish a checked draft, or archive. */
function Review({ rows }: { rows: ContextRow[] }) {
  const missing = missingStarters(rows);
  return <Panel id="review" title="Editorial review" className={s.review}
    info="A saved record is a draft in review. Open its official source, compare every detail, and publish it. A change to a published record stays a draft until it is published; archiving takes a record off the page."
    tools={missing > 0 ? <form action={addStartersAction}><button className="quiet"><Icon name="plus" size={15} />Add the SEM starter drafts</button></form> : undefined}>
    <details className={s.add}>
      <summary><Icon name="plus" size={15} />Add a record</summary>
      <RecordForm />
    </details>
    {rows.length > 0 ? <ul className={s.queue}>
      {rows.map(row => <li key={row.id} className={s.entry} data-status={row.status}>
        <div className={s.entryHead}>
          <span className={s.status}>{statusLabel(row)}</span>
          <b>{row.draft.title}</b>
          <span className={s.meta}>{row.category === 'statistic' ? 'Population statistic' : 'Rule change'} · changed by {row.author} · {dayLabel(row.updated_at)}</span>
        </div>
        {row.status === 'review' && <form action={publishContextAction} className={s.publish}>
          <input type="hidden" name="id" value={row.id} />
          <span className={s.draft}>{row.category === 'statistic' && <><Value record={row.draft} /> · </>}{row.draft.geography} · {row.draft.period} ·{' '}
            <a className="text-link" href={row.draft.reference} target="_blank" rel="noreferrer">open the source ({host(row.draft.reference)})</a></span>
          <label className={s.check}><input type="checkbox" name="checked" required /><span>I opened the official source and every detail matches it.</span></label>
          <button>Publish</button>
        </form>}
        <div className={s.manage}>
          <details>
            <summary>Edit</summary>
            <RecordForm id={row.id} category={row.category} record={row.draft} />
          </details>
          {row.status !== 'archived' && <details>
            <summary>Archive</summary>
            <form action={archiveContextAction} className={s.inline}>
              <input type="hidden" name="id" value={row.id} />
              <span>Take it off the page? The draft stays here.</span>
              <button className="quiet">Archive</button>
            </form>
          </details>}
        </div>
      </li>)}
    </ul> : <p className="empty">No records yet. Add one, or start from the SEM drafts and check them against their sources.</p>}
  </Panel>;
}
