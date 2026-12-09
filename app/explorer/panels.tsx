import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './explorer.module.css';
import { number } from '../../lib/market';
import { MIN_BASE_SHARE } from '../../lib/metrics/constants';
import { addMonths, OTHER_PROFESSIONAL, type allMetrics, type MetricResult, type Source, type TrendRow } from '../../lib/metrics';
import type { Filter } from '../../lib/metrics/filter';
import { educationLabels, experienceLabels, explorerHref, monthHref, skillRowHref, toggleHref } from '../../lib/metrics/explorer';

export type Metrics = Awaited<ReturnType<typeof allMetrics>>;

// Formatting -----------------------------------------------------------------------------------------

/** A share in whole percent, or a dash when the base is below the small-number threshold (metrics §1.5). */
export const percent = (share: number | null, base: number) => {
  if (share === null || base < MIN_BASE_SHARE) return '–';
  return share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`;
};

const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-CH', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(monthDate(month));
const shortMonth = (month: string) => new Intl.DateTimeFormat('en-CH', { month: 'short', timeZone: 'UTC' }).format(monthDate(month));
const periodLabel = (from: string, to: string) => (from === to ? monthLabel(from) : `${monthLabel(from)} – ${monthLabel(to)}`);
export const dateLabel = (date: string | null) => date
  ? new Intl.DateTimeFormat('en-CH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
  : 'unknown date';
/** "1 job", "2 jobs". */
const jobs = (count: number) => `${number(count)} ${count === 1 ? 'job' : 'jobs'}`;
const signed = (value: number) => (value > 0 ? `+${number(value)}` : value < 0 ? `−${number(-value)}` : '±0');

// Building blocks --------------------------------------------------------------------------------------

const linkProps = { scroll: false, prefetch: false } as const;

function Panel({ title, subtitle, wide, actions, result, notes, children }: {
  title: string; subtitle?: ReactNode; wide?: boolean; actions?: ReactNode;
  result: MetricResult<unknown>; notes?: string[]; children: ReactNode;
}) {
  const footnotes = notes ?? result.notes;
  const small = result.base > 0 && result.base < MIN_BASE_SHARE;
  return <section className={`${s.panel} ${wide ? s.wide : ''}`}>
    <div className={s.panelHead}>
      <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      {actions}
    </div>
    {children}
    <footer className={s.panelFoot}>
      <SourceLine source={result.source} base={result.base} />
      {(footnotes.length > 0 || small) && <ul>
        {small && <li>Base too small for percentages: counts only.</li>}
        {footnotes.map(note => <li key={note}>{note}</li>)}
      </ul>}
    </footer>
  </section>;
}

export const SourceLine = ({ source, base }: { source: Source; base?: number }) =>
  <span>Source: {source.label} · as of {dateLabel(source.asOf)}{base !== undefined && <> · base {number(base)} {base === 1 ? 'job' : 'jobs'}</>}</span>;

type Bar = { key: string; label: string; count: number; share: number | null; href?: string; selected?: boolean; other?: boolean; tag?: string; title?: string };

function Bars({ rows, base, caption, anySelected = false, scale }: { rows: Bar[]; base: number; caption: string; anySelected?: boolean; scale?: number }) {
  if (!rows.length) return <p className={s.empty}>No postings in this selection.</p>;
  const max = scale ?? Math.max(...rows.map(row => row.count));
  return <ol className={s.bars} aria-label={caption}>
    <li className={s.barHead} aria-hidden="true"><span>{caption}</span><span /><span>Share</span><span>Jobs</span></li>
    {rows.map(row => {
      const inner = <>
        <span className={s.barLabel}>{row.label}{row.tag && <span className={s.tag}>{row.tag}</span>}{row.selected && <span className={s.srOnly}> (selected)</span>}</span>
        <span className={s.barTrack}><i style={{ width: `${max ? (row.count / max) * 100 : 0}%` }} /></span>
        <span className={s.value}>{percent(row.share, base)}</span>
        <span className={s.count}>{number(row.count)}</span>
      </>;
      const props = {
        className: s.barRow,
        title: row.title ?? `${row.label}: ${jobs(row.count)}`,
        'data-selected': String(Boolean(row.selected)),
        'data-muted': String(anySelected && !row.selected && !row.other),
        'data-other': String(Boolean(row.other)),
      };
      return <li key={row.key}>{row.href ? <Link href={row.href} {...linkProps} {...props}>{inner}</Link> : <div {...props}>{inner}</div>}</li>;
    })}
  </ol>;
}

function Switch({ options }: { options: { label: string; href: string; current: boolean }[] }) {
  return <nav className={s.switch} aria-label="Panel view">
    {options.map(option => <Link key={option.label} href={option.href} {...linkProps} aria-current={option.current ? 'true' : undefined}>{option.label}</Link>)}
  </nav>;
}

// M2 -------------------------------------------------------------------------------------------------

/** Tile positions (column, row) that keep each canton roughly where it lies; LI has no tile (metrics M2). */
const tiles: Record<string, [number, number]> = {
  BS: [2, 0], SH: [4, 0],
  JU: [1, 1], BL: [2, 1], AG: [3, 1], ZH: [4, 1], TG: [5, 1], AR: [6, 1],
  NE: [0, 2], SO: [1, 2], LU: [2, 2], ZG: [3, 2], SZ: [4, 2], SG: [5, 2], AI: [6, 2],
  VD: [0, 3], BE: [1, 3], OW: [2, 3], NW: [3, 3], UR: [4, 3], GL: [5, 3], GR: [6, 3],
  GE: [0, 4], FR: [1, 4], VS: [2, 4], TI: [4, 4],
};
const MAP_STEPS = 5;

export function CantonPanel({ result, filter }: { result: Metrics['cantons']; filter: Filter }) {
  const { cantons, unknown } = result.data;
  const max = Math.max(1, ...cantons.map(canton => canton.count));
  const step = (count: number) => (count ? Math.max(1, Math.ceil((count / max) * MAP_STEPS)) : 0);
  const anySelected = filter.canton.length > 0;
  const listed = cantons.filter(canton => canton.count > 0 || filter.canton.includes(canton.code));
  return <Panel title="Postings by canton" wide result={result}
    subtitle="A job with locations in several cantons counts in each. Click a canton to filter.">
    <div className={s.mapLayout}>
      <div>
        <div className={s.map} role="list" aria-label="Map of Swiss cantons">
          {cantons.filter(canton => tiles[canton.code]).map(canton => {
            const [column, row] = tiles[canton.code];
            const selected = filter.canton.includes(canton.code);
            return <Link key={canton.code} role="listitem" href={toggleHref(filter, 'canton', canton.code)} {...linkProps} className={s.tile}
              style={{ gridColumn: column + 1, gridRow: row + 1 }} data-step={step(canton.count)} data-selected={String(selected)}
              title={`${canton.label}: ${jobs(canton.count)}${canton.share !== null ? `, ${percent(canton.share, result.base)}` : ''}`}>
              {canton.code}<small>{number(canton.count)}</small>{selected && <span className={s.srOnly}> (selected)</span>}
            </Link>;
          })}
        </div>
        <div className={s.scale} aria-hidden="true">
          <span>0</span><i style={{ background: 'var(--map-0)' }} />
          {Array.from({ length: MAP_STEPS }, (_, index) => <i key={index} style={{ background: `var(--map-${index + 1})` }} />)}
          <span>{jobs(max)}</span>
        </div>
      </div>
      <Bars caption="Canton" base={result.base} anySelected={anySelected} rows={[
        ...listed.map(canton => ({ key: canton.code, label: `${canton.label} (${canton.code})`, count: canton.count, share: canton.share,
          href: toggleHref(filter, 'canton', canton.code), selected: filter.canton.includes(canton.code) })),
        ...(unknown || filter.canton.includes('unknown') ? [{ key: 'unknown', label: 'No location', count: unknown, share: result.base ? unknown / result.base : null,
          href: toggleHref(filter, 'canton', 'unknown'), selected: filter.canton.includes('unknown'), other: true }] : []),
      ]} />
    </div>
  </Panel>;
}

// M3 -------------------------------------------------------------------------------------------------

export function RolesPanel({ result, filter }: { result: Metrics['roles']; filter: Filter }) {
  const { level, family, rows } = result.data;
  const occupations = level === 'occupation';
  return <Panel title={occupations ? 'Occupations' : 'Role families'} result={result}
    subtitle={occupations ? 'ESCO occupations within the selected family.' : 'Click a family to filter; one selected family opens its occupations.'}>
    {occupations && family && <div className={s.crumbs}>
      <Link href={explorerHref(filter, next => { next.role = []; next.occ = []; })} {...linkProps}>All role families</Link><span>›</span><span>{family.label}</span>
    </div>}
    <Bars caption={occupations ? 'Occupation' : 'Role family'} base={result.base}
      anySelected={occupations ? filter.occ.length > 0 : filter.role.length > 0}
      rows={rows.map(row => ({
        key: row.id ?? 'unmapped', label: row.label, count: row.count, share: row.share,
        href: row.id ? toggleHref(filter, occupations ? 'occ' : 'role', row.id) : undefined,
        selected: row.id !== null && (occupations ? filter.occ : filter.role).includes(row.id),
        other: row.id === null || row.id === 'rf:other-it',
        title: `${row.label}: ${jobs(row.count)}; entry-level ${percent(row.entryShare, row.count)}`,
      }))} />
  </Panel>;
}

// M4 and M5 ------------------------------------------------------------------------------------------

export function HardSkillsPanel({ result, filter }: { result: Metrics['hardSkills']; filter: Filter }) {
  const { level, parent, rows } = result.data;
  const ids = rows.map(row => row.id);
  const up = parent && explorerHref(filter, next => {
    next.skill = next.skill.filter(id => id !== parent.id && !ids.includes(id));
    if (parent.parentId) next.skill.push(parent.parentId);
  });
  return <Panel title="Hard skills" result={result}
    subtitle={`${level === 'category' ? 'Categories' : level === 'skill' ? 'Skills' : 'Tools'}: share of jobs that ask for each. Click to drill down.`}>
    {parent && <div className={s.crumbs}>
      <Link href={explorerHref(filter, next => { next.skill = []; })} {...linkProps}>All categories</Link><span>›</span><span>{parent.label}</span>
      {parent.parentId && up && <Link href={up} {...linkProps}>(one level up)</Link>}
    </div>}
    <Bars caption={level === 'category' ? 'Category' : level === 'skill' ? 'Skill' : 'Tool'} base={result.base} anySelected={rows.some(row => filter.skill.includes(row.id))}
      rows={rows.map(row => ({
        key: row.id, label: row.label, count: row.count, share: row.share,
        href: skillRowHref(filter, row.id, parent?.id ?? null), selected: filter.skill.includes(row.id), other: row.id === OTHER_PROFESSIONAL,
        title: `${row.label}: ${jobs(row.count)}, ${number(row.required)} of them as a requirement`,
      }))} />
  </Panel>;
}

export function SoftSkillsPanel({ result, filter }: { result: Metrics['softSkills']; filter: Filter }) {
  return <Panel title="Soft skills" result={result} subtitle="Share of jobs that name each soft skill.">
    <Bars caption="Soft skill" base={result.base} anySelected={filter.soft.length > 0}
      rows={result.data.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: row.share,
        href: toggleHref(filter, 'soft', row.id), selected: filter.soft.includes(row.id) }))} />
  </Panel>;
}

// M6 -------------------------------------------------------------------------------------------------

export function LanguagesPanel({ result, filter }: { result: Metrics['languages']; filter: Filter }) {
  const { combinations, germanNotRequired, noneStated, germanLevels } = result.data;
  const germanJobs = germanLevels.reduce((sum, row) => sum + row.count, 0);
  return <Panel title="Spoken languages" result={result} subtitle="Required languages per job, as a combination. Preferred languages are left out.">
    <div className={s.stat}>
      <strong>{percent(germanNotRequired.share, germanNotRequired.base)}</strong>
      <span>German not required: {number(germanNotRequired.count)} of {number(germanNotRequired.base)} jobs that state a language; {number(noneStated)} state none.</span>
    </div>
    <div className={s.pair}>
      <div><h3>Combinations</h3>
        <Bars caption="Languages" base={result.base} anySelected={filter.langset.length > 0}
          rows={combinations.map(row => ({ key: row.key, label: row.label, count: row.count, share: row.share,
            href: row.key === 'other' ? undefined : toggleHref(filter, 'langset', row.key),
            selected: filter.langset.includes(row.key), other: row.key === 'other' || row.key === 'none' }))} />
      </div>
      <div><h3>Minimum German level</h3>
        <Bars caption="Level" base={germanJobs}
          rows={germanLevels.map(row => ({ key: row.level, label: row.level === 'unknown' ? 'Level not stated' : row.level.replace('-', '–'),
            count: row.count, share: row.share, other: row.level === 'unknown' }))} />
      </div>
    </div>
  </Panel>;
}

// M7 -------------------------------------------------------------------------------------------------

export function EmployersPanel({ result, filter }: { result: Metrics['employers']; filter: Filter }) {
  const all = filter.employersWithAgencies;
  return <Panel title="Top employers" result={result}
    subtitle={<>{percent(result.data.agencyShare, result.base)} of these jobs come through recruitment agencies.</>}
    actions={<Switch options={[
      { label: 'Direct employers', href: explorerHref(filter, next => { next.employersWithAgencies = false; }), current: !all },
      { label: 'With agencies', href: explorerHref(filter, next => { next.employersWithAgencies = true; }), current: all },
    ]} />}>
    <Bars caption="Employer" base={result.base} anySelected={filter.company.length > 0}
      rows={result.data.rows.map(row => ({ key: row.id, label: row.label, count: row.count, share: row.share, tag: row.isAgency ? 'agency' : undefined,
        href: toggleHref(filter, 'company', row.id), selected: filter.company.includes(row.id) }))} />
  </Panel>;
}

// M8 -------------------------------------------------------------------------------------------------

export function DemandPanel({ result, filter }: { result: Metrics['demand']; filter: Filter }) {
  const { months, earlier, change } = result.data;
  const max = Math.max(1, ...months.map(row => row.count));
  const lastComplete = months.length ? addMonths(months[months.length - 1].month, -1) : null;
  const peak = months.reduce((best, row) => (row.count > best.count ? row : best), months[0]);
  const selected = (month: string) => (filter.from !== null || filter.to !== null)
    && (!filter.from || month >= filter.from) && (!filter.to || month <= filter.to);
  const anySelected = months.some(row => selected(row.month));
  return <Panel title="New postings per month" result={result}
    subtitle="By creation month. Click a month to filter; click it again to clear.">
    {change && <div className={s.change}>
      <span><strong>{number(change.period.count)}</strong> in {periodLabel(change.period.from, change.period.to)}</span>
      <span><strong>{signed(change.delta)}</strong>{change.pct !== null && <> ({change.pct > 0 ? '+' : ''}{Math.round(change.pct * 100)}%)</>} vs {periodLabel(change.previous.from, change.previous.to)} ({number(change.previous.count)})</span>
    </div>}
    <div>
      <div className={s.columns} role="list" aria-label="Postings per month">
        {months.map(row => {
          const label = row.partial || row.month === lastComplete || row.month === peak?.month || (anySelected && selected(row.month));
          return <Link key={row.month} role="listitem" href={monthHref(filter, row.month)} {...linkProps} className={s.column}
            data-muted={String(anySelected && !selected(row.month))} data-partial={String(row.partial)}
            title={`${monthLabel(row.month)}: ${jobs(row.count)}${row.partial ? ' (month in progress)' : ''}`}>
            {label && <b>{number(row.count)}</b>}
            <i style={{ height: `${(row.count / max) * 82}%` }} />
            <span className={s.srOnly}>{monthLabel(row.month)}: {jobs(row.count)}{row.partial ? ', month in progress' : ''}</span>
          </Link>;
        })}
      </div>
      <div className={s.monthLabels} aria-hidden="true">
        {months.map((row, index) => <span key={row.month}>{shortMonth(row.month)}{(index === 0 || row.month.endsWith('-01')) && <><br />{row.month.slice(0, 4)}</>}{row.partial && <><br />partial</>}</span>)}
      </div>
    </div>
    {earlier > 0 && months.length > 0 && <p className={s.periods}>Created before {monthLabel(months[0].month)}: {jobs(earlier)} (not shown as columns).</p>}
    <details className={s.details}><summary>Table view</summary>
      <table><thead><tr><th>Month</th><th>Jobs</th></tr></thead><tbody>
        {earlier > 0 && months.length > 0 && <tr><td>Before {monthLabel(months[0].month)}</td><td>{number(earlier)}</td></tr>}
        {months.map(row => <tr key={row.month}><td>{monthLabel(row.month)}{row.partial ? ' (partial)' : ''}</td><td>{number(row.count)}</td></tr>)}
      </tbody></table>
    </details>
  </Panel>;
}

// M9 -------------------------------------------------------------------------------------------------

function TrendList({ title, rows, href }: { title: string; rows: TrendRow[]; href: (id: string) => string }) {
  return <div><h3>{title}</h3>
    {rows.length ? <ul className={s.trendList}>{rows.map(row => <li key={row.id}>
      <Link href={href(row.id)} {...linkProps} title={`${row.label}: ${Math.round(row.p0 * 100)}% → ${Math.round(row.p1 * 100)}% of jobs (z = ${row.z.toFixed(1)})`}>
        <span>{row.change > 0 ? '↑' : '↓'} {row.label}</span><b>{row.change > 0 ? '+' : '−'}{Math.abs(row.change * 100).toFixed(1)} pp</b>
      </Link></li>)}</ul> : <p className={s.empty}>No significant change.</p>}
  </div>;
}

export function TrendsPanel({ result, filter }: { result: Metrics['trends']; filter: Filter }) {
  const { periods, roles, skills, status } = result.data;
  const message = status === 'base-too-small' ? result.notes[0] : null;
  return <Panel title="Rising and falling" result={result} notes={message ? result.notes.slice(1) : result.notes}
    subtitle="Change in share between two periods, listed only when it is significant (|z| ≥ 1.96)."
    actions={<Switch options={[3, 6].map(months => ({
      label: `${months} months`, current: filter.trendMonths === months,
      href: explorerHref(filter, next => { next.trendMonths = months as 3 | 6; }),
    }))} />}>
    <p className={s.periods}>{periodLabel(periods.p0.from, periods.p0.to)}: {jobs(periods.n0)} · {periodLabel(periods.p1.from, periods.p1.to)}: {jobs(periods.n1)}</p>
    {message ? <p className={s.notice}>{message}</p> : <div className={s.trendGrid}>
      <TrendList title="Role families rising" rows={roles.rising} href={id => toggleHref(filter, 'role', id)} />
      <TrendList title="Role families falling" rows={roles.falling} href={id => toggleHref(filter, 'role', id)} />
      <TrendList title="Skills rising" rows={skills.rising} href={id => skillRowHref(filter, id, null)} />
      <TrendList title="Skills falling" rows={skills.falling} href={id => skillRowHref(filter, id, null)} />
    </div>}
  </Panel>;
}

// M10 ------------------------------------------------------------------------------------------------

export function EntryBarrierPanel({ result, filter }: { result: Metrics['entryBarrier']; filter: Filter }) {
  const { experience, education } = result.data;
  return <Panel title="Entry barrier" result={result} subtitle="Minimum experience and minimum accepted education. Each group adds up to all jobs.">
    <div className={s.pair}>
      <div><h3>Experience</h3>
        <Bars caption="Years" base={result.base} anySelected={filter.exp.length > 0} scale={result.base}
          rows={experience.map(row => ({ key: row.bucket, label: experienceLabels[row.bucket], count: row.count, share: row.share,
            href: toggleHref(filter, 'exp', row.bucket), selected: filter.exp.includes(row.bucket), other: row.bucket === 'unknown' }))} />
      </div>
      <div><h3>Education</h3>
        <Bars caption="Level" base={result.base} anySelected={filter.edu.length > 0} scale={result.base}
          rows={education.map(row => ({ key: row.bucket, label: educationLabels[row.bucket], count: row.count, share: row.share,
            href: toggleHref(filter, 'edu', row.bucket), selected: filter.edu.includes(row.bucket), other: row.bucket === 'unknown' }))} />
      </div>
    </div>
  </Panel>;
}
