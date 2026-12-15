// The active filters as removable chips, shared by the Overview, the Builder and Jobs, so a filter looks and
// behaves the same on every page. A chip is the page's URL without that value; filters are added in the menus.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './filters.module.css';
import { FilterMenu, type MenuGroup } from './filter-menu';
import type { Query } from '../../lib/query';
import type { Chip, FilterChange, FilterOptions } from '../../lib/metrics/explorer';
import type { Filter } from '../../lib/metrics/filter';

/** An on/off filter: a chip while on, a checkbox under "Only". `name` and `value` are its place in the address. */
export type FilterFlag = { on: boolean; chip: string; name: string; value: string; href: string; title?: string };

const linkProps = { scroll: false, prefetch: false } as const;

/** The on/off filters, with the page's link for switching each. */
export function filterFlags(filter: Filter, link: (change: FilterChange) => string): FilterFlag[] {
  return [
    { on: filter.entry, chip: 'Open to beginners', name: 'entry', value: '1', title: 'Only jobs that say they are open to beginners',
      href: link(next => { next.entry = !next.entry; }) },
    { on: filter.reach, chip: 'For our learners', name: 'reach', value: '1', title: REACH_TITLE,
      href: link(next => { next.reach = !next.reach; }) },
    { on: filter.excludeAgencies, chip: 'Direct employers only', name: 'agencies', value: 'exclude', title: 'Leave out jobs posted through recruitment agencies',
      href: link(next => { next.excludeAgencies = !next.excludeAgencies; }) },
    { on: filter.excludeStale, chip: 'No stale postings', name: 'stale', value: 'exclude', title: 'Leave out jobs created more than 365 days before the as-of date',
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
  </div>;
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

const without = (query: Query, keys: string[]) => Object.fromEntries(Object.entries(query).filter(([key]) => !keys.includes(key)));

/**
 * One menu per filter, with a search field and checkboxes; "Apply" writes the ticked values into the page's address.
 * Occupations follow the selected role families. With `flags` the last menu, "Only", holds the on/off filters.
 */
export function AddFilters({ action, keep, filter, options, keys, flags, className }: {
  action: string; keep: Query; filter: Filter; options: FilterOptions; keys: AddKey[]; flags?: FilterFlag[]; className?: string;
}) {
  return <div className={className ? `${s.add} ${className}` : s.add}>
    {keys.map(key => {
      const chosen = filter[key] as string[];
      const option = (item: { value: string; label: string }) => ({ ...item, name: key, checked: chosen.includes(item.value) });
      const value = options[key];
      let groups: MenuGroup[];
      if (key === 'occ' || key === 'skill') {
        let grouped = value as FilterOptions['occ'];
        if (key === 'occ' && filter.role.length) grouped = grouped.filter(group => filter.role.includes(group.key));
        groups = grouped.map(group => ({ label: group.label, options: group.options.map(option) }));
      } else groups = [{ options: (value as FilterOptions['canton']).map(option) }];
      if (!groups.some(group => group.options.length)) return null;
      return <FilterMenu key={`${key}|${chosen.join('+')}`} label={addLabels[key]} action={action} groups={groups}>
        <HiddenQuery query={without(keep, [key])} />
      </FilterMenu>;
    })}
    {flags && <FilterMenu key={`only|${flags.map(flag => Number(flag.on)).join('')}`} label="Only" action={action}
      groups={[{ options: flags.map(flag => ({ name: flag.name, value: flag.value, label: flag.chip, checked: flag.on, title: flag.title })) }]}>
      <HiddenQuery query={without(keep, flags.map(flag => flag.name))} />
    </FilterMenu>}
  </div>;
}
