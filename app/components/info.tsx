'use client';

import { useId, useState, type ReactNode } from 'react';

/**
 * The ⓘ next to a title. Its explanation shows on hover, focus or tap, so the page itself stays short
 * (docs/redesign-plan.md V2). Near the right edge of the window the explanation opens to the left.
 */
export function Info({ children, label = 'About this' }: { children: ReactNode; label?: string }) {
  const id = useId();
  const [end, setEnd] = useState(false);
  const place = (element: HTMLElement) => setEnd(element.getBoundingClientRect().left > window.innerWidth - 330);
  return <span className="info" data-align={end ? 'end' : 'start'} onMouseEnter={event => place(event.currentTarget)}
    onFocus={event => place(event.currentTarget)}>
    <button type="button" className="info-dot" aria-label={label} aria-describedby={id}>i</button>
    <span className="info-tip" role="tooltip" id={id}>{children}</span>
  </span>;
}
