'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * A job in the list. On wide screens the posting opens beside the list, so the list keeps its scroll position;
 * on narrow screens the posting replaces the list, so the page starts at the top.
 */
export function JobLink({ href, current, className, children }: { href: string; current: boolean; className: string; children: ReactNode }) {
  return <Link href={href} className={className} scroll={false} prefetch={false} aria-current={current ? 'true' : undefined}
    onClick={() => { if (window.matchMedia('(max-width: 1000px)').matches) window.scrollTo(0, 0); }}>{children}</Link>;
}
