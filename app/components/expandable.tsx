'use client';

import { useState, type ReactNode } from 'react';

/** A long list that shows its first rows; "Show all" opens the rest (rows marked data-extra, docs/redesign-plan.md V6). */
export function Expandable({ total, children }: { total: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className="expandable" data-expanded={String(open)}>
    {children}
    <button type="button" className="more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${total}`}</button>
  </div>;
}
