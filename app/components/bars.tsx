import Link from 'next/link';
import type { ReactNode } from 'react';
import { jobsLabel, number, percent } from '../../lib/format';
import { Expandable } from './expandable';
import { Icon } from './icons';

/** One row of a ranked list. "Other" rows (catch-alls, not stated) are grey; selected rows are tinted. */
export type BarRow = {
  key: string; label: ReactNode; count: number; share: number | null; href?: string; selected?: boolean; other?: boolean; tag?: string; title?: string;
};

const linkProps = { scroll: false, prefetch: false } as const;

/**
 * A ranked bar list: label, bar, share and jobs. The whole row links to the filtered page; the first `top` rows show
 * and "Show all" opens the rest, but a selected row always shows (docs/redesign-plan.md V4, V6).
 */
export function Bars({ rows, base, caption, anySelected = false, scale, top = 8 }: {
  rows: BarRow[]; base: number; caption: string; anySelected?: boolean; scale?: number; top?: number;
}) {
  if (!rows.length) return <p className="empty">No postings in this selection.</p>;
  const max = scale ?? Math.max(...rows.map(row => row.count));
  const list = <ol className="bars" aria-label={caption}>
    <li className="bar-head" aria-hidden="true"><span /><span /><span>Share</span><span>Jobs</span><span /></li>
    {rows.map((row, index) => {
      const width = max && row.count ? Math.max(1.5, (row.count / max) * 100) : 0;
      const inner = <>
        <span className="bar-label">{row.label}{row.tag && <span className="tag">{row.tag}</span>}{row.selected && <span className="sr-only"> (selected)</span>}</span>
        <span className="bar-track"><i style={{ width: `${width}%` }} /></span>
        <span className="bar-share">{percent(row.share, base)}</span>
        <span className="bar-count">{number(row.count)}</span>
        {row.href ? <Icon name="arrow" size={14} className="bar-go" /> : <span />}
      </>;
      const props = {
        className: 'bar-row',
        title: row.title ?? `${typeof row.label === 'string' ? row.label : caption}: ${jobsLabel(row.count)}`,
        'data-selected': String(Boolean(row.selected)),
        'data-muted': String(anySelected && !row.selected && !row.other),
        'data-other': String(Boolean(row.other)),
      };
      return <li key={row.key} data-extra={String(index >= top && !row.selected)} data-radar-row={typeof row.label === 'string' ? row.label : undefined}>
        {row.href ? <Link href={row.href} {...linkProps} {...props}>{inner}</Link> : <div {...props}>{inner}</div>}
      </li>;
    })}
  </ol>;
  return rows.length > top ? <Expandable total={rows.length}>{list}</Expandable> : list;
}
