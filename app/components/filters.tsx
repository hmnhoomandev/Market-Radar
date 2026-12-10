// The active filters as removable chips, shared by the Overview, the Builder and Jobs, so a filter looks and
// behaves the same on every page. Links only: each chip and toggle is the page's URL with that one change.

import Link from 'next/link';
import type { ReactNode } from 'react';
import s from './filters.module.css';
import type { Chip, FilterChange } from '../../lib/metrics/explorer';
import type { Filter } from '../../lib/metrics/filter';

/** An on/off filter: a chip while on, a dashed "+ …" link while off (unless the page offers its own switch). */
export type FilterFlag = { on: boolean; chip: string; add?: string; href: string; title?: string };

const linkProps = { scroll: false, prefetch: false } as const;

/** The three on/off filters, with the page's link for switching each. */
export function filterFlags(filter: Filter, link: (change: FilterChange) => string): FilterFlag[] {
  return [
    { on: filter.entry, chip: 'Open to beginners', add: '+ Open to beginners', title: 'Only jobs that say they are open to beginners',
      href: link(next => { next.entry = !next.entry; }) },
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

/** A chip that switches a setting rather than removing a filter (the any/all switch for skills). */
export function SwitchChip({ href, group, label }: { href: string; group: string; label: string }) {
  return <Link className={s.chip} href={href} {...linkProps}><small>{group}</small><b>{label}</b><i aria-hidden="true">⇄</i></Link>;
}
