import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { staffSession } from '../../lib/auth/session';
import { radarEnabled } from '../../lib/radar/guard';
import { AppFrame, type NavGroup } from './sidebar';

/** The pages in the sidebar. The Team and Data groups are for signed-in staff only. */
function navigation(staff: boolean): NavGroup[] {
  const market: NavGroup = { name: 'Market', items: [
    { label: 'Overview', href: '/', icon: 'overview' },
    { label: 'Builder', href: '/builder', icon: 'builder' },
    { label: 'Jobs', href: '/jobs', icon: 'jobs' },
    { label: 'Brief', href: '/brief', icon: 'brief' },
  ] };
  if (!staff) return [market];
  const team: NavGroup = { name: 'Team', items: [
    { label: 'Saved reports', href: '/reports', icon: 'bookmark' },
    { label: 'People & policy', href: '/policy', icon: 'people' },
  ] };
  return [market, team, { name: 'Data', items: [{ label: 'Quality', href: '/quality', icon: 'quality' }] }];
}

export async function Shell({ children }: { children: ReactNode }) {
  const [session, store] = await Promise.all([staffSession(), cookies()]);
  const who = session ? (session.id === 'local' ? 'Local editor' : `Staff · ${session.role}`) : null;
  // AI Radar answers from the same data as the pages: real for staff, demo for guests (docs/insights-plan.md I16).
  const radar = radarEnabled() ? (session ? 'real' : 'demo') : null;
  return <AppFrame groups={navigation(Boolean(session))} who={who} collapsed={store.get('radar_sidebar')?.value === 'collapsed'} radar={radar}>
    {children}
  </AppFrame>;
}
