// The Sources tab (docs/quality-page-plan.md): one card per source with its way to get more (limits and counts under
// "Details"), a card for a new source, and the folded history of the loads.

import Link from 'next/link';
import s from './quality.module.css';
import { Fold } from './details';
import { dayLabel, number, periodLabel } from '../../../lib/format';
import { missingDays } from '../../../lib/pipeline/next-step';
import { HEADCOUNT_ATTRIBUTION, HEADCOUNT_SOURCE } from '../../../lib/sources/headcountlabs/adapter';
import type { LoadRow, SourceRow } from '../../../lib/pipeline/sources';

const when = (value: string | null) => value
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value))
  : '—';

const addHref = (source: string) => `/quality?add=file&source=${source}`;

export type TechmapCard = { left: number; resetAt: string | null; loadedThrough: string | null; today: string; waiting: { id: string }[] };

export type HeadcountCard = { waiting: number; recordsLeft: number };

/** TechMap and Headcount Labs have their cards before anything was loaded from them: it is where postings come from. */
const unloaded = (source: string, name: string): SourceRow => ({ source, name, kind: 'API', jobs: 0, counted: 0, linked: 0, not_it: 0, to_check: 0, from: null, to: null, complete: null, last_load: null });

export function SourceCards({ sources, editor, techmap, headcount }: { sources: SourceRow[]; editor: boolean; techmap: TechmapCard; headcount: HeadcountCard }) {
  const rows = [...sources];
  for (const [source, name] of [['techmap', 'TechMap'], [HEADCOUNT_SOURCE, 'Headcount Labs']]) if (!rows.some(row => row.source === source)) rows.push(unloaded(source, name));
  const gap = missingDays(techmap.loadedThrough, techmap.today);
  return <><div className={s.cards}>
    {rows.map(row => <section className={`panel ${s.source}`} key={row.source} aria-label={row.name}>
      <h2>{row.name}</h2>
      <p className={s.big}>{number(row.counted)} <small>jobs</small></p>
      <p className={s.note}>{row.last_load ? `Updated ${when(row.last_load.finished_at)}` : 'Nothing loaded yet'}</p>
      {row.source === 'techmap' && gap && <p className={s.note}><b className={s.gap} title={`Missing ${dayLabel(gap.from)} to ${dayLabel(gap.to)}`}>{number(gap.days)} {gap.days === 1 ? 'day' : 'days'} missing</b></p>}
      {row.source === 'techmap' && editor && techmap.waiting.length > 0 && <p className={s.note}><Link className="text-link" href={`/quality?upload=${techmap.waiting[0].id}`}>Downloaded postings wait to be loaded</Link></p>}
      <details className={s.more}>
        <summary>Details</summary>
        <ul>
          <li>{row.kind}</li>
          {row.from && row.to && <li>Posted {periodLabel(row.from.slice(0, 7), row.to.slice(0, 7))}</li>}
          {row.last_load && row.last_load.new_jobs !== null && <li>Last load: {number(row.last_load.new_jobs)} new</li>}
          {row.source === 'techmap' && gap && <li>Missing {dayLabel(gap.from)} to {dayLabel(gap.to)}</li>}
          {row.source === 'techmap' && <li>{number(techmap.left)} free requests left{techmap.resetAt && `, more on ${dayLabel(techmap.resetAt)}`}</li>}
          {row.source === HEADCOUNT_SOURCE && <><li>{number(headcount.waiting)} downloaded, not loaded</li><li>{number(headcount.recordsLeft)} free records left</li></>}
        </ul>
      </details>
      {editor && (row.source === 'techmap' || row.source === HEADCOUNT_SOURCE
        ? <Link className="button quiet" href={`/quality?add=${row.source === 'techmap' ? 'techmap' : 'headcount'}`}>Get postings</Link>
        : <Link className="button quiet" href={addHref(row.source)}>Upload a new file</Link>)}
    </section>)}
    {editor && <section className={`panel ${s.source} ${s.add}`} aria-label="Add data">
      <h2>Add data</h2>
      <p className={s.note}>A new source or file.</p>
      <Link className="button quiet" href="/quality?add=source">Add data</Link>
    </section>}
  </div>
  <p className={s.credit}>{HEADCOUNT_ATTRIBUTION}</p></>;
}

/** One line that says what became of a load's records. */
function outcome(load: LoadRow) {
  if (load.status !== 'ok') return load.status === 'running' ? 'running' : 'stopped before the end';
  const parts = [
    load.new_jobs !== null && `${number(load.new_jobs)} new`,
    load.known ? `${number(load.known)} already known` : '',
    load.linked ? `${number(load.linked)} linked to another source` : '',
    load.not_it ? `${number(load.not_it)} not IT` : '',
    load.repeated ? `${number(load.repeated)} repeated` : '',
    load.invalid ? `${number(load.invalid)} unusable` : '',
  ].filter(Boolean).join(' · ');
  return `${load.records !== null ? `${number(load.records)} in the file → ` : ''}${parts}`;
}

export function LoadHistory({ loads }: { loads: LoadRow[] }) {
  return <Fold title="Load history" note={`${number(loads.length)} latest`}>
    {loads.length === 0 ? <p className="empty">Nothing has been loaded yet.</p> : loads.map(load => <details className={s.load} key={load.id}>
      <summary>{when(load.started_at)} · {load.name}<span>{outcome(load)}</span></summary>
      <div>
        <p>{load.input ?? 'file'}{load.jobs > 0 && <> · the AI has read {number(load.read_by_ai)} of the {number(load.jobs)} postings last seen in it</>}</p>
        {load.not_it_titles.length > 0 && <><p>Left out as not IT:</p><ul>{load.not_it_titles.map((item, index) =>
          <li key={index}>{item.title} <small>{item.reason}</small></li>)}</ul></>}
        {load.warnings.length > 0 && <><p>Notes:</p><ul>{load.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></>}
      </div>
    </details>)}
  </Fold>;
}
