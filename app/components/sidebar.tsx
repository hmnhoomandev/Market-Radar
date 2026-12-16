'use client';

// The app frame: a sidebar that collapses to icons on wide screens and slides in as a drawer on narrow ones.
// The collapsed state is kept in the radar_sidebar cookie, so the server renders it the same way next time.
// In AI Radar's Tour frame (`?embed=1`, docs/radar-plan.md E11) only the page itself is drawn.

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { signOutAction } from '../signin/actions';
import { Icon, type IconName } from './icons';
import { RadarLauncher } from './radar-launcher';

export type NavItem = { label: string; href: string; icon: IconName };
export type NavGroup = { name: string; items: NavItem[] };

export function AppFrame({ groups, who, signInAvailable, collapsed: initial, radar, credit, embed = false, children }: {
  groups: NavGroup[]; who: string | null; signInAvailable: boolean; collapsed: boolean; credit: boolean;
  /** Whether AI Radar is set up, so its button shows. */
  radar: boolean;
  /** The page is shown in AI Radar's Tour frame: no menu, no button. */
  embed?: boolean;
  children: ReactNode;
}) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(initial);
  const [open, setOpen] = useState(false);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `radar_sidebar=${next ? 'collapsed' : 'open'}; path=/; max-age=31536000; samesite=lax`;
  };
  const current = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/'));
  const link = ({ label, href, icon }: NavItem) => <Link key={href} href={href} className="nav-link" title={collapsed ? label : undefined}
    aria-current={current(href) ? 'page' : undefined} onClick={() => setOpen(false)}>
    <Icon name={icon} /><span className="nav-label">{label}</span></Link>;

  if (embed) return <div className="app embed"><div className="content">{children}</div></div>;
  return <div className="app" data-collapsed={String(collapsed)} data-open={String(open)}>
    <a className="skip" href="#content">Skip to content</a>
    <aside className="sidebar" aria-label="Main menu">
      <div className="sidebar-top">
        <Link href="/" className="brand" aria-label="Market Radar home" onClick={() => setOpen(false)}>
          <Image src="/powercoders.svg" unoptimized width={553} height={65} alt="Powercoders" priority />
          <span>Market Radar</span>
        </Link>
        <Link href="/" className="brand-mark" aria-label="Market Radar home">{'{ }'}</Link>
        <button type="button" className="icon-button collapse-toggle" onClick={toggle}
          aria-label={collapsed ? 'Expand the menu' : 'Collapse the menu'} title={collapsed ? 'Expand the menu' : 'Collapse the menu'}>
          <Icon name={collapsed ? 'expand' : 'collapse'} size={16} />
        </button>
        <button type="button" className="icon-button mobile-only" onClick={() => setOpen(false)} aria-label="Close the menu" hidden={!open}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <nav aria-label="Pages">
        {groups.map(group => <div className="nav-group" key={group.name}><span>{group.name}</span>{group.items.map(link)}</div>)}
        {!who && signInAvailable && <div className="nav-group">
          <span>Powercoders</span>
          {link({ label: 'Staff sign in', href: '/signin', icon: 'signin' })}
        </div>}
      </nav>
      <div className="sidebar-bottom">
        {link({ label: 'Settings', href: '/settings', icon: 'settings' })}
        {who && <form action={signOutAction}><button className="nav-link" title={collapsed ? 'Sign out' : undefined}>
            <Icon name="signout" /><span className="nav-label">Sign out</span></button></form>}
        {who && <span className="who" title={who}>{who}</span>}
      </div>
    </aside>
    <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
    <div className="content">
      <div className="mobile-bar">
        <button type="button" className="icon-button" onClick={() => setOpen(true)} aria-label="Open the menu"><Icon name="menu" size={16} /></button>
        <Image src="/powercoders.svg" unoptimized width={553} height={65} alt="Powercoders" />
        <span>Market Radar</span>
      </div>
      {children}
      <footer className="site-footer"><span>Powercoders Market Radar</span>{credit
        ? <span>Job data: <a href="https://headcountlabs.com" target="_blank" rel="noreferrer">Headcount Labs</a>, ODbL 1.0</span>
        : <span>Swiss IT job market intelligence</span>}</footer>
    </div>
    {radar && <RadarLauncher />}
  </div>;
}
