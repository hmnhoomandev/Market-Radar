import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { staffSession } from '../../lib/auth/session';
import { AppFrame, type NavGroup } from './sidebar';

/** The pages in the sidebar. The Data group is for signed-in staff only. */
function navigation(staff: boolean): NavGroup[] {
  const market: NavGroup = { name: 'Market', items: [
    { label: 'Overview', href: '/', icon: 'overview' },
    { label: 'Builder', href: '/builder', icon: 'builder' },
    { label: 'Jobs', href: '/jobs', icon: 'jobs' },
  ] };
  return staff ? [market, { name: 'Data', items: [{ label: 'Quality', href: '/quality', icon: 'quality' }] }] : [market];
}

export async function Shell({ children }: { children: ReactNode }) {
  const [session, store] = await Promise.all([staffSession(), cookies()]);
  const who = session ? (session.id === 'local' ? 'Local editor' : `Staff · ${session.role}`) : null;
  return <AppFrame groups={navigation(Boolean(session))} who={who} collapsed={store.get('radar_sidebar')?.value === 'collapsed'}>
    {children}
  </AppFrame>;
}
