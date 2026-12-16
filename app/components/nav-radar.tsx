'use client';

// A radar in the middle of the window while the next view is on its way (a filter, a click in a chart, a page).
// It starts on a click on a link of this app or on sending a GET form, and ends when the address has changed.

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { RadarSpinner } from './radar-spinner';

/** Quick answers need no radar, and a click that led nowhere must not leave it on. */
const SHOW_AFTER_MS = 350;
const GIVE_UP_MS = 30_000;

export function NavRadar() {
  const address = `${usePathname()}?${useSearchParams()}`;
  const [from, setFrom] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const busy = from === address;

  useEffect(() => {
    const here = () => `${window.location.pathname}${window.location.search}`;
    const start = () => { setShown(false); setFrom(`${window.location.pathname}?${new URLSearchParams(window.location.search)}`); };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target || link.hasAttribute('download') || link.origin !== window.location.origin) return;
      // Downloads and anchors on this page do not change the view.
      if (link.pathname.endsWith('/export') || `${link.pathname}${link.search}` === here()) return;
      start();
    };
    const submit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      if (form.method === 'get' && form.getAttribute('action')?.startsWith('/')) start();
    };
    document.addEventListener('click', click, true);
    document.addEventListener('submit', submit, true);
    return () => { document.removeEventListener('click', click, true); document.removeEventListener('submit', submit, true); };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const show = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    const stop = setTimeout(() => setFrom(null), GIVE_UP_MS);
    return () => { clearTimeout(show); clearTimeout(stop); };
  }, [busy]);

  return <div role="status">{busy && shown && <span className="radar-busy"><RadarSpinner /><span className="label">Updating…</span></span>}</div>;
}
