import { cookies, headers } from 'next/headers';
import type { ReactNode } from 'react';
import { staffSession, editorEnabled } from '../../lib/auth/session';
import { EMBED_HEADER } from '../../lib/embed';
import { currentDataset } from '../../lib/data/dataset';
import { radarEnabled } from '../../lib/radar/guard';
import { AppFrame, type NavGroup } from './sidebar';

function navigation(radar: boolean, staff: boolean): NavGroup[] {
  const market: NavGroup = { name: 'Market', items: [
    { label: 'Overview', href: '/', icon: 'overview' },
    { label: 'Builder', href: '/builder', icon: 'builder' },
    // The postings themselves are for staff.
    ...(staff ? [{ label: 'Jobs', href: '/jobs', icon: 'jobs' } as const] : []),
    { label: 'Market Pulse', href: '/brief', icon: 'brief' },
    // AI Radar's own page (docs/radar-plan.md E1), when the server has a model key.
    ...(radar ? [{ label: 'AI Radar', href: '/radar', icon: 'radar' } as const] : []),
  ] };
  const team: NavGroup = { name: 'Team', items: [
    { label: 'Saved reports', href: '/reports', icon: 'bookmark' },
    { label: 'People & policy', href: '/policy', icon: 'people' },
  ] };
  return [market, team, { name: 'Data', items: [{ label: 'Data Sources and Quality', href: '/quality', icon: 'quality' }] }];
}

export async function Shell({ children }: { children: ReactNode }) {
  const [session, store, sent] = await Promise.all([staffSession(), cookies(), headers()]);
  const who = session ? (session.id === 'local' ? 'Admin' : `Staff · ${session.role}`) : null;
  const radar = radarEnabled();
  // The licence of the guests' data asks for its source to be named wherever it is shown.
  const credit = (await currentDataset()).kind === 'open';
  return <AppFrame groups={navigation(radar, Boolean(session))} credit={credit} who={who} signInAvailable={editorEnabled()} collapsed={store.get('radar_sidebar')?.value === 'collapsed'} radar={radar}
    embed={sent.get(EMBED_HEADER) === '1'}>
    {children}
  </AppFrame>;
}
