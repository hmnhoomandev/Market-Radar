// The active filters as removable chips, shared by the Overview, the Builder and Jobs, so a filter looks and
// behaves the same on every page. Links only: each chip and toggle is the page's URL with that one change.

import Form from 'next/form';
import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './filters.module.css';
import { AutoSelect, LinkSelect } from './controls';
import type { Query } from '../../lib/query';
import type { Chip, FilterChange, FilterOptions } from '../../lib/metrics/explorer';
import type { Filter } from '../../lib/metrics/filter';

/** An on/off filter: a chip while on, a dashed "+ …" link while off (unless the page offers its own switch). */
export type FilterFlag = { on: boolean; chip: string; add?: string; href: string; title?: string };

const linkProps = { scroll: false, prefetch: false } as const;

/** The on/off filters, with the page's link for switching each. */
export function filterFlags(filter: Filter, link: (change: FilterChange) => string): FilterFlag[] {
  return [
    { on: filter.entry, chip: 'Open to beginners', add: '+ Open to beginners', title: 'Only jobs that say they are open to beginners',
      href: link(next => { next.entry = !next.entry; }) },
    { on: filter.reach, chip: 'For our learners', add: '+ For our learners', title: REACH_TITLE,
      href: link(next => { next.reach = !next.reach; }) },
    { on: filter.excludeAgencies, chip: 'Direct employers only', add: '+ Direct employers only', title: 'Leave out jobs posted through recruitment agencies',
      href: link(next => { next.excludeAgencies = !next.excludeAgencies; }) },
    { on: filter.excludeStale, chip: 'No stale postings', add: '+ Hide stale postings', title: 'Leave out jobs created more than 365 days before the as-of date',
      href: link(next => { next.excludeStale = !next.excludeStale; }) },
  ];
}

export function FilterChips({ chips, flags = [], clearHref, empty, children }: {
  chips: Chip[]; flags?: FilterFlag[]; clearHref?: string;
  /** Said when no filter is on; pages that need no such line leave it out. */
  empty?: string;
  /** More chips after the filters, such as the any/all switch for several skills. */
  children?: ReactNode;
}) {
  const any = chips.length > 0 || flags.some(flag => flag.on);
  return <div className={s.chips}>
    {chips.map(chip => <Link key={chip.href + chip.label} className={s.chip} href={chip.href} {...linkProps}
      aria-label={`Remove filter ${chip.group}: ${chip.label}`}><small>{chip.group}</small><b>{chip.label}</b><i aria-hidden="true">✕</i></Link>)}
    {flags.filter(flag => flag.on).map(flag => <Link key={flag.chip} className={s.chip} href={flag.href} {...linkProps}
      aria-label={`Remove filter: ${flag.chip}`}><b>{flag.chip}</b><i aria-hidden="true">✕</i></Link>)}
    {children}
    {any && clearHref && <Link className={s.clear} href={clearHref} {...linkProps}>Clear all</Link>}
    {!any && empty && <span className={s.none}>{empty}</span>}
    {flags.filter(flag => !flag.on && flag.add).map(flag => <Link key={flag.chip} className={s.toggle} href={flag.href} {...linkProps}
      title={flag.title}>{flag.add}</Link>)}
  </div>;
}

/**
 * The on/off filters that are off, as one "+ Only" select next to the others (the Overview); those that are on
 * show as chips. Without JavaScript they are links.
 */
export function OnlyFilters({ flags, className }: { flags: FilterFlag[]; className?: string }) {
  const off = flags.filter(flag => !flag.on);
  if (!off.length) return null;
  const options = off.map(flag => ({ label: (flag.add ?? flag.chip).replace(/^\+ /, ''), href: flag.href, title: flag.title }));
  return <>
    <LinkSelect label="Add a filter: only some jobs" placeholder="+ Only" options={options}
      className={className ? `${s.addSelect} ${className}` : s.addSelect} />
    <noscript>{off.map(flag => <Link key={flag.chip} className={s.toggle} href={flag.href} {...linkProps}>{flag.add ?? flag.chip}</Link>)}</noscript>
  </>;
}

/** A chip that switches a setting rather than removing a filter (the any/all switch for skills). */
export function SwitchChip({ href, group, label }: { href: string; group: string; label: string }) {
  return <Link className={s.chip} href={href} {...linkProps}><small>{group}</small><b>{label}</b><i aria-hidden="true">⇄</i></Link>;
}

export const REACH_TITLE = 'Open to beginners, and German is not required above B1';

/** Hidden inputs that carry a query through a form, so that a select adds to the current filter instead of replacing it. */
export function HiddenQuery({ query }: { query: Query }) {
  return <>{Object.entries(query).flatMap(([key, value]) => [value ?? []].flat()
    .map((item, index) => <input key={`${key}-${index}`} type="hidden" name={key} value={item} />))}</>;
}

export type AddKey = 'canton' | 'role' | 'occ' | 'company' | 'skill' | 'soft' | 'lang' | 'exp' | 'edu' | 'level' | 'source';
const addLabels: Record<AddKey, string> = {
  canton: 'Canton', role: 'Role family', occ: 'Occupation', company: 'Employer', skill: 'Skill or tool', soft: 'Soft skill',
  lang: 'Language', exp: 'Experience', edu: 'Education', level: 'Level', source: 'Source',
};

/**
 * "+ Canton", "+ Role family", ...: one select per filter. Picking a value submits the page's address with that
 * value added; values already chosen are left out, and occupations follow the selected role families.
 */
export function AddFilters({ action, keep, filter, options, keys, className }: {
  action: string; keep: Query; filter: Filter; options: FilterOptions; keys: AddKey[]; className?: string;
}) {
  return <div className={className ? `${s.add} ${className}` : s.add}>
    {keys.map(key => {
      const chosen = filter[key] as string[];
      const free = <T extends { value: string }>(list: T[]) => list.filter(option => !chosen.includes(option.value));
      const value = options[key];
      const grouped = key === 'occ' || key === 'skill';
      let groups = grouped ? (value as FilterOptions['occ']) : [];
      if (key === 'occ' && filter.role.length) groups = groups.filter(group => filter.role.includes(group.key));
      groups = groups.map(group => ({ ...group, options: free(group.options) })).filter(group => group.options.length);
      const flat = grouped ? [] : free(value as FilterOptions['canton']);
      if (!flat.length && !groups.length) return null;
      return <Form key={`${key}|${chosen.join('+')}`} action={action} scroll={false} prefetch={false}>
        <HiddenQuery query={keep} />
        <AutoSelect name={key} label={`Add a filter: ${addLabels[key]}`} defaultValue="" placeholder={`+ ${addLabels[key]}`}
          options={flat} groups={groups} className={s.addSelect} />
        <noscript><button className="quiet">Add</button></noscript>
      </Form>;
    })}
  </div>;
}
