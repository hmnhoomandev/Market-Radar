'use client';

// The AI Radar button on every page (docs/radar-plan.md E1, E6): it opens the AI Radar page and tells it which page
// it came from, so "here" in a question means that page's filter. The page is read when the button is clicked, so
// the link never goes stale while the filters change.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import { RADAR_PAGE } from '../../lib/radar/types';
import { Icon } from './icons';

export function RadarLauncher() {
  const path = usePathname();
  const router = useRouter();
  if (path === RADAR_PAGE) return null;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = `${RADAR_PAGE}?from=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    // A click with a modifier (a new tab or window) follows the address itself; a plain click goes through the router.
    event.currentTarget.href = target;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    router.push(target);
  };
  return <Link href={RADAR_PAGE} prefetch={false} className="button radar-launcher" onClick={open} data-radar-launcher aria-label="AI Radar" title="AI Radar">
    <Icon name="radar" size={18} />
  </Link>;
}
