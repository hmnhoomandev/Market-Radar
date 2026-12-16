'use client';

// The Tour's stage (docs/radar-plan.md E2, E5, E11): a page of the site in a frame without the menu (?embed=1),
// scrolled to the panel the answer talks about, with that panel in a spotlight and the rows it names lit. The pages
// of the current answer load in frames ahead of time, so a new step shows its page at once.

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { embedHref } from '../../lib/embed';
import type { TourView } from '../../lib/radar/tour';
import { Icon } from '../components/icons';
import { RadarSpinner } from '../components/radar-spinner';
import s from './radar.module.css';

/** At most this many pages are kept loaded. */
const KEEP = 5;

/**
 * Scrolls inside a framed page until the elements are fully in view: first any scrolling box around them, then the
 * page itself. Only the frame moves, never the AI Radar page.
 */
function reveal(window: Window, elements: Element[]) {
  for (const element of elements) {
    for (let box = element.parentElement; box && box !== window.document.body; box = box.parentElement) {
      const style = window.getComputedStyle(box);
      const [outer, inner] = [box.getBoundingClientRect(), element.getBoundingClientRect()];
      if (/auto|scroll/.test(style.overflowY) && box.scrollHeight > box.clientHeight && (inner.top < outer.top || inner.bottom > outer.bottom)) {
        box.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
      }
      if (/auto|scroll/.test(style.overflowX) && box.scrollWidth > box.clientWidth && (inner.left < outer.left || inner.right > outer.right)) {
        box.scrollLeft += inner.left - outer.left - 8;
      }
    }
  }
  const boxes = elements.map(element => element.getBoundingClientRect());
  const top = Math.min(...boxes.map(box => box.top));
  const bottom = Math.max(...boxes.map(box => box.bottom));
  if (top >= 12 && bottom <= window.innerHeight - 12) return;
  // In the middle of the frame; rows too far apart to fit together start near its top.
  const space = Math.max(16, (window.innerHeight - (bottom - top)) / 2);
  window.scrollTo({ top: Math.max(0, top + window.scrollY - space), behavior: 'smooth' });
}

/**
 * Marks the panel and the rows in a framed page, and scrolls to the rows. With `arrive`, or with no row named, the
 * panel is shown from its start: the top of the page when the whole panel fits there.
 */
function light(frame: HTMLIFrameElement | null | undefined, target: string, rows: string[], arrive: boolean) {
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
  for (const element of lit) {
    element.setAttribute('data-radar-lit', '');
    // A row behind "Show all" is opened, so that it can be seen.
    const list = element.getAttribute('data-extra') === 'true' ? element.closest('.expandable[data-expanded="false"]') : null;
    // The button keeps its words right; the attribute shows the row at once, before the page has drawn again.
    list?.querySelector<HTMLButtonElement>('button.more')?.click();
    list?.setAttribute('data-expanded', 'true');
  }
  const visible = lit.filter(element => element.getClientRects().length);
  if (visible.length) reveal(window, visible);
  else if (spot && (arrive || !rows.length)) {
    const box = spot.getBoundingClientRect();
    const fits = box.bottom + window.scrollY <= window.innerHeight - 12;
    window.scrollTo({ top: fits ? 0 : Math.max(0, box.top + window.scrollY - 16), behavior: 'smooth' });
  }
}

export function Stage({ view, rows, preload, turn }: { view: TourView; rows: string[]; preload: string[]; turn?: number }) {
  const [loaded, setLoaded] = useState<string[]>([]);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const pages = [...new Set([view.href, ...preload])].slice(0, KEEP);
  const ready = loaded.includes(view.href);
  // The rows as one value, so the frame is marked again only when they change, not on every render.
  const lit = rows.join('\n');
  /** The view the stage last scrolled to, so that its panel is scrolled to once. */
  const arrived = useRef('');

  // The view or its rows changed: mark them in the frame that shows it (once it has loaded).
  useEffect(() => {
    if (!ready) return;
    const frame = frames.current.get(view.href);
    const list = lit ? lit.split('\n') : [];
    const place = `${turn} ${view.href} ${view.target}`;
    const arrive = arrived.current !== place;
    // A page kept loaded still stands where it was last scrolled to: a new view starts at the top.
    if (arrive) frame?.contentWindow?.scrollTo({ top: 0, behavior: 'instant' });
    light(frame, view.target, list, arrive);
    // A page may still be drawing (fonts, the map): mark again a moment later.
    const again = window.setTimeout(() => { light(frame, view.target, list, arrive); arrived.current = place; }, 400);
    return () => window.clearTimeout(again);
  }, [ready, view.href, view.target, lit, turn]);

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
      {!ready && <p className={s.stageWait}><RadarSpinner />Opening the page…</p>}
    </div>
  </section>;
}
