import Link from 'next/link';
import type { ReactNode } from 'react';
import { Info } from './info';

/**
 * A titled card: the title with an ⓘ for its explanation, the panel's own switches on the right, the content,
 * and one source line at the bottom (docs/redesign-plan.md V2). `radar` names it for AI Radar's Tour (E11).
 */
export function Panel({ title, info, tools, source, className, id, radar, children }: {
  title: string; info?: ReactNode | ReactNode[]; tools?: ReactNode; source?: ReactNode; className?: string; id?: string; radar?: string; children: ReactNode;
}) {
  const notes = [info].flat().filter(note => note !== undefined && note !== null && note !== false && note !== '');
  return <section id={id} className={className ? `panel card ${className}` : 'panel card'} aria-label={title} data-radar={radar}>
    <header className="panel-head">
      <h2>{title}</h2>
      {notes.length > 0 && <Info label={`About “${title}”`}>{notes.map((note, index) => <p key={index}>{note}</p>)}</Info>}
      {tools && <div className="panel-tools">{tools}</div>}
    </header>
    {children}
    {source && <footer className="source">{source}</footer>}
  </section>;
}

/** Two or three views of one panel, as links: the choice lives in the URL like every other setting. */
export function Segmented({ label, options }: { label: string; options: { label: string; href: string; current: boolean }[] }) {
  return <nav className="segmented" aria-label={label}>
    {options.map(option => <Link key={option.label} href={option.href} scroll={false} prefetch={false}
      aria-current={option.current ? 'true' : undefined}>{option.label}</Link>)}
  </nav>;
}
