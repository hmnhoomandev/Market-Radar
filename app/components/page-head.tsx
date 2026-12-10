import type { ReactNode } from 'react';
import { DataBadge } from './data-badge';
import { Info } from './info';

/** The top of a page: its title, its own actions, and (on market pages) which data it shows. No lead text (redesign V2). */
export function PageHead({ title, info, data = false, children }: { title: string; info?: ReactNode; data?: boolean; children?: ReactNode }) {
  return <header className="page-head">
    <h1>{title}</h1>
    {info && <Info label={`About ${title}`}>{info}</Info>}
    {(children || data) && <div className="page-actions">{children}{data && <DataBadge />}</div>}
  </header>;
}
