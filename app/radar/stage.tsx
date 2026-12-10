'use client';

// The Tour's stage (docs/radar-plan.md E2, E5, E11): a page of the site in a frame without the menu (?embed=1),
// scrolled to the panel the answer talks about, with that panel in a spotlight and the rows it names lit. The pages
// of the current answer load in frames ahead of time, so a new step shows its page at once.

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { embedHref } from '../../lib/embed';
import type { TourView } from '../../lib/radar/tour';
import { Icon } from '../components/icons';
import s from './radar.module.css';

/** At most this many pages are kept loaded. */
const KEEP = 5;

/** Marks the panel and the rows in a framed page, and scrolls the frame to them (not the AI Radar page). */
function light(frame: HTMLIFrameElement | null | undefined, target: string, rows: string[]) {
  const document = frame?.contentDocument;
  const window = frame?.contentWindow;
  if (!document?.body || !window) return;
  for (const element of document.querySelectorAll('[data-radar-spot], [data-radar-lit]')) {
    element.removeAttribute('data-radar-spot');
    element.removeAttribute('data-radar-lit');
  }
  const spot = target ? document.querySelector(`[data-radar="${CSS.escape(target)}"]`) : null;
  spot?.setAttribute('data-radar-spot', '');
  const wanted = new Set(rows.map(row => row.toLocaleLowerCase()));
  const named = (root: ParentNode) => [...root.querySelectorAll('[data-radar-row]')]
    .filter(element => wanted.has((element.getAttribute('data-radar-row') ?? '').toLocaleLowerCase()));
  // The rows in the panel, or anywhere on the page when the panel has none of them (the Builder's table below it).
  const lit = wanted.size ? (spot && named(spot).length ? named(spot) : named(document)) : [];
  for (const element of lit) element.setAttribute('data-radar-lit', '');
  const focus = lit.find(element => element.getClientRects().length) ?? spot;
  if (!focus) return;
  const box = focus.getBoundingClientRect();
  const fits = box.top >= 12 && box.bottom <= window.innerHeight - 12;
  if (focus === spot || !fits) window.scrollTo({ top: Math.max(0, box.top + window.scrollY - (focus === spot ? 16 : window.innerHeight / 3)), behavior: 'smooth' });
}

export function Stage({ view, rows, preload }: { view: TourView; rows: string[]; preload: string[] }) {
  const [loaded, setLoaded] = useState<string[]>([]);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const pages = [...new Set([view.href, ...preload])].slice(0, KEEP);
  const ready = loaded.includes(view.href);
  // The rows as one value, so the frame is marked again only when they change, not on every render.
  const lit = rows.join('\n');

  // The view or its rows changed: mark them in the frame that shows it (once it has loaded).
  useEffect(() => {
    if (!ready) return;
    const frame = frames.current.get(view.href);
    const list = lit ? lit.split('\n') : [];
    light(frame, view.target, list);
    // A page may still be drawing (fonts, the map): mark again a moment later.
    const again = window.setTimeout(() => light(frame, view.target, list), 400);
    return () => window.clearTimeout(again);
  }, [ready, view.href, view.target, lit]);

  return <section className={s.stage} aria-label="Tour: the page AI Radar talks about">
    <div className={s.stageBar}>
      <span className={s.stageTitle}>{view.title}</span>
      <Link className={s.stageOpen} href={view.href} prefetch={false} title="Open this page">Open page<Icon name="arrow" size={13} /></Link>
    </div>
    <div className={s.stageFrames}>
      {pages.map(href => <iframe key={href} src={embedHref(href)} title={href === view.href ? view.title : 'A page loaded ahead'}
        hidden={href !== view.href} tabIndex={href === view.href ? 0 : -1}
        ref={element => { if (element) frames.current.set(href, element); else frames.current.delete(href); }}
        onLoad={() => setLoaded(current => (current.includes(href) ? current : [...current.slice(-(KEEP * 2)), href]))} />)}
      {!ready && <p className={s.stageWait}><i aria-hidden="true" />Opening the page…</p>}
    </div>
  </section>;
}
