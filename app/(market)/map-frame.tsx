'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import s from './overview.module.css';

type Hover = { x: number; y: number; title: string; text: string; d: string };

/**
 * The canton map's behaviour around the server-drawn SVG: a tip that follows the pointer, an outline over the
 * canton under it, and clicks that change the filter without a page load or a jump to the top.
 */
export function MapFrame({ viewBox, children }: { viewBox: string; children: ReactNode }) {
  const router = useRouter();
  const [hover, setHover] = useState<Hover | null>(null);
  return <div className={s.mapFrame}
    onPointerMove={event => {
      const link = (event.target as Element).closest('a[data-title]');
      if (!link) return setHover(null);
      const box = event.currentTarget.getBoundingClientRect();
      setHover({
        x: event.clientX - box.left, y: event.clientY - box.top, title: link.getAttribute('data-title') ?? '',
        text: link.getAttribute('data-text') ?? '', d: link.querySelector('path')?.getAttribute('d') ?? '',
      });
    }}
    onPointerLeave={() => setHover(null)}
    onClick={event => {
      const link = (event.target as Element).closest('a');
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      router.push(link.getAttribute('href') ?? '/', { scroll: false });
    }}>
    {children}
    {hover && <>
      <svg className={s.mapHover} viewBox={viewBox} aria-hidden="true"><path d={hover.d} /></svg>
      <div className={s.mapTip} style={{ left: hover.x, top: hover.y }} aria-hidden="true"><b>{hover.title}</b><span>{hover.text}</span></div>
    </>}
  </div>;
}
