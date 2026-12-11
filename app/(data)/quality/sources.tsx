// The top of /quality (docs/data-pipeline-plan.md §11): what came in, from which source and period, how much of it was new,
// and what needs a person's look. It describes the data, not the market.

import type { ReactNode } from 'react';
import { Panel } from '../../components/panel';
import { dayLabel, number, periodLabel } from '../../../lib/format';
import type { CheckItem, LoadRow, SourceRow, SourcesOverview } from '../../../lib/pipeline/sources';
import s from './quality.module.css';

const when = (value: string | null) => value
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Zurich' }).format(new Date(value))
  : '—';

/** The average of the shares of the fields a posting should fill; the title names each one. */
function Complete({ complete }: { complete: NonNullable<SourceRow['complete']> }) {
  const parts = [['place', complete.canton], ['text', complete.text], ['workload', complete.workload], ['level', complete.level]] as const;
  const mean = parts.reduce((sum, [, value]) => sum + value, 0) / parts.length;
  const detail = parts.map(([name, value]) => `${name} ${Math.round(100 * value)}%`).join(' · ');
  return <span title={detail}><span className={s.bar}><i style={{ width: `${Math.round(100 * mean)}%` }} /></span>{Math.round(100 * mean)}%</span>;
}

function Tile({ label, value, note }: { label: string; value: number; note: ReactNode }) {
  return <div className={s.card}><span className={s.cardLabel}>{label}</span><strong>{number(value)}</strong><small>{note}</small></div>;
}

const status = (load: LoadRow) => load.status === 'ok' ? 'ok' : load.status === 'running' ? 'running' : 'stopped';

function Funnel({ overview }: { overview: SourcesOverview }) {
  const { last } = overview;
  if (!last) return <Panel title="Last load"><p className="empty">Nothing has been loaded yet.</p></Panel>;
  const funnel = last.funnel;
  const title = `${last.name} · ${when(last.finished_at)}`;
  if (!funnel) return <Panel title="Last load" info="This load was made before the intake gate existed, so its funnel was not recorded."><p className="empty">{title}: no funnel recorded.</p></Panel>;
  const rows: [string, number, 'main' | 'grey' | 'link'][] = [
    ['Arrived', funnel.arrived, 'main'],
    ['Valid', funnel.arrived - funnel.invalid, 'main'],
    ['Repeat of a record in the file', funnel.repeated, 'grey'],
    ['Already in the database', funnel.known, 'grey'],
    ['Same job, other source', funnel.linked, 'link'],
    ['Not IT', funnel.not_it, 'grey'],
    ['To check', funnel.to_check, 'link'],
    ['New jobs', funnel.new + funnel.to_check, 'main'],
    ['Read by AI', last.read_by_ai ?? 0, 'main'],
  ];
  return <Panel title="Last load" info="Every record of the file, in the order it can leave the pipeline. “New jobs” include those listed under To check."
    tools={<span className={s.panelNote}>{title}</span>}>
    <div className={s.funnel}>
      {rows.map(([label, value, tone]) => <div className={s.funnelRow} key={label}>
        <span>{label}</span>
        <div className={s.track}><i data-tone={tone} style={{ width: `${funnel.arrived ? Math.max(value ? 1.5 : 0, (100 * value) / funnel.arrived) : 0}%` }} /></div>
        <b>{number(value)}</b>
      </div>)}
    </div>
  </Panel>;
}

function Loads({ loads }: { loads: LoadRow[] }) {
  return <Panel title="Loads" info="The latest loads, newest first.">
    {loads.length === 0 ? <p className="empty">No loads yet.</p> : <div className={s.runs}>
      {loads.map(load => <div className={s.run} key={load.id}>
        <div><b>{when(load.started_at)} · {load.name}</b><small>{load.input ?? 'file'}</small></div>
        <div className={s.chips}>
          {load.new_jobs !== null && <span className={s.chip} data-tone="new">{number(load.new_jobs)} new</span>}
          {load.known ? <span className={s.chip}>{number(load.known)} known</span> : null}
          {load.linked ? <span className={s.chip}>{number(load.linked)} linked</span> : null}
          {load.not_it ? <span className={s.chip}>{number(load.not_it)} not IT</span> : null}
          {load.invalid ? <span className={s.chip}>{number(load.invalid)} invalid</span> : null}
        </div>
        <span className={s.pill} data-tone={status(load)}>{status(load)}</span>
      </div>)}
    </div>}
  </Panel>;
}

function Items({ title, info, items, total, empty, line }: {
  title: string; info: string; items: CheckItem[]; total: number; empty: string; line: (item: CheckItem) => ReactNode;
}) {
  return <Panel title={title} info={info} tools={<span className={s.panelNote}>{total ? `${number(total)} in all` : ''}</span>}>
    {items.length === 0 ? <p className="empty">{empty}</p> : <div className={s.items}>
      {items.map((item, index) => <div className={s.item} key={index}>{line(item)}</div>)}
      {total > items.length && <div className={s.item} data-tone="more">{number(total - items.length)} more…</div>}
    </div>}
  </Panel>;
}

const sourceName = (source: string | null) => source ?? 'another source';

export function SourcesSection({ overview }: { overview: SourcesOverview }) {
  const { totals, sources } = overview;
  return <>
    <section className={s.tiles} aria-label="Sources at a glance">
      <Tile label="Jobs in the database" value={totals.jobs} note={`from ${number(totals.sources)} ${totals.sources === 1 ? 'source' : 'sources'}`} />
      <Tile label="Counted in the pages" value={totals.counted} note="IT, not a repeat, not removed" />
      <Tile label="Found in 2 sources" value={totals.in_several} note="stored once" />
      <Tile label="To check" value={totals.to_check} note="unsure matches" />
    </section>

    <Panel title="Sources" info="One line per source. “Counted” are the jobs the pages use. The period is the earliest and latest date the postings were created. “Complete” is the average share of postings with a place, a text, a workload and a level; hover it for each.">
      <div className="table-scroll"><table>
        <thead><tr><th>Source</th><th>Last load</th><th>Jobs</th><th>Counted</th><th>New in last load</th><th>Known</th><th>Not IT</th><th>Period</th><th>Complete</th></tr></thead>
        <tbody>
          {sources.map(row => <tr key={row.source}>
            <td><b>{row.name}</b><br /><small className={s.dim}>{row.kind}</small></td>
            <td>{row.last_load ? when(row.last_load.finished_at) : <span className={s.pill} data-tone="off">not loaded</span>}</td>
            <td>{number(row.jobs)}</td>
            <td>{number(row.counted)}</td>
            <td>{row.last_load?.new_jobs != null ? number(row.last_load.new_jobs) : '—'}</td>
            <td>{row.last_load?.known != null ? number(row.last_load.known) : '—'}</td>
            <td>{number(row.not_it)}</td>
            <td>{row.from && row.to ? periodLabel(row.from.slice(0, 7), row.to.slice(0, 7)) : '—'}</td>
            <td>{row.complete ? <Complete complete={row.complete} /> : '—'}</td>
          </tr>)}
          {sources.length === 0 && <tr><td colSpan={9}>No source has sent anything yet.</td></tr>}
        </tbody>
      </table></div>
    </Panel>

    <div className={s.two}>
      <Funnel overview={overview} />
      <Loads loads={overview.loads} />
    </div>

    <div className={s.two} id="check">
      <Items title="To check" info="The same company and nearly the same job in two sources: the record is stored as a job of its own until a person decides." items={overview.to_check}
        total={totals.to_check} empty="Nothing to check."
        line={item => <>
          <b>{item.title}</b> · {item.company ?? 'company unknown'} · {dayLabel(item.created_at)}<small>{sourceName(item.source)}</small>
          {item.twin_title && <><span className={s.arrow}>↔</span> {item.twin_title} · {dayLabel(item.twin_created_at)}<small>{sourceName(item.twin_source)} · {item.reason}</small></>}
        </>} />
      <Items title="Left out as not IT" info="Postings whose title says they are not IT. They are not stored as jobs. Reading a few each month finds a rule that throws out real IT jobs." items={overview.not_it}
        total={totals.not_it} empty="Nothing was left out."
        line={item => <><b>{item.title}</b> · {item.company ?? 'company unknown'}<small>{sourceName(item.source)} · {item.reason}</small></>} />
    </div>
  </>;
}
