// The Sources tab (docs/quality-page-plan.md): one card per source with its way to get more, a card for a new source, and
// the history of the loads, each with what happened to its records.

import Link from 'next/link';
import s from './quality.module.css';
import { Panel } from '../../components/panel';
import { number, periodLabel } from '../../../lib/format';
import type { LoadRow, SourceRow } from '../../../lib/pipeline/sources';

const when = (value: string | null) => value
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value))
  : '—';

const addHref = (source?: string) => `/quality?add=file${source ? `&source=${source}` : ''}#add`;

export function SourceCards({ sources, editor }: { sources: SourceRow[]; editor: boolean }) {
  return <div className={s.cards}>
    {sources.map(row => <section className={`panel ${s.source}`} key={row.source} aria-label={row.name}>
      <h2>{row.name} <small>· {row.kind}</small></h2>
      <p className={s.big}>{number(row.counted)} <small>jobs counted</small></p>
      <p className={s.note}>
        {row.from && row.to ? <>Posted {periodLabel(row.from.slice(0, 7), row.to.slice(0, 7))}<br /></> : null}
        {row.last_load
          ? <>Last load {when(row.last_load.finished_at)}{row.last_load.new_jobs !== null && <>: {number(row.last_load.new_jobs)} new</>}</>
          : 'Nothing loaded yet'}
      </p>
      {editor && row.source !== 'techmap' && <Link className="button quiet" href={addHref(row.source)}>Upload a new file</Link>}
    </section>)}
    {editor && <section className={`panel ${s.source} ${s.add}`} aria-label="Add data">
      <h2>Add data</h2>
      <p className={s.note}>A file from a new provider: JSON, CSV, Excel (.xlsx) or TXT table.</p>
      <Link className="button quiet" href={addHref()}>Upload a file</Link>
    </section>}
  </div>;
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
  return <Panel title="Load history" info="The latest loads, newest first. Open one for its file and its notes.">
    {loads.length === 0 ? <p className="empty">Nothing has been loaded yet.</p> : loads.map(load => <details className={s.load} key={load.id}>
      <summary>{when(load.started_at)} · {load.name}<span>{outcome(load)}</span></summary>
      <div>
        <p>{load.input ?? 'file'}{load.jobs > 0 && <> · the AI has read {number(load.read_by_ai)} of the {number(load.jobs)} postings last seen in it</>}</p>
        {load.not_it_titles.length > 0 && <><p>Left out as not IT:</p><ul>{load.not_it_titles.map((item, index) =>
          <li key={index}>{item.title} <small>{item.reason}</small></li>)}</ul></>}
        {load.warnings.length > 0 && <><p>Notes:</p><ul>{load.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></>}
      </div>
    </details>)}
  </Panel>;
}
