import type { Metadata } from 'next';
import { PageHead } from '../components/page-head';
import { currentDataset } from '../../lib/data/dataset';
import type { Connection } from '../../lib/data/db';
import { one, type Query } from '../../lib/query';
import { pageContext } from '../../lib/radar/engine';
import { radarEnabled, safePage } from '../../lib/radar/guard';
import { voiceEnabled, voiceId } from '../../lib/voice/elevenlabs';
import { VOICES } from '../../lib/voice/voices';
import { RadarApp, type Here } from './radar-app';

// AI Radar's own page (docs/radar-plan.md E1, E5, E6): the chat on the left, the stage on the right. The button on
// the other pages opens it with ?from=<the page>, whose filter is what "here" means in a question.

export const metadata: Metadata = { title: 'AI Radar · Market Radar' };

const PAGE_NAMES: Record<string, string> = { '/': 'Overview', '/builder': 'Builder', '/jobs': 'Jobs' };

/** "Overview · Zürich · open to beginners" for a page with a filter; nothing for a page without one. */
async function here(db: Connection, from: string): Promise<Here | null> {
  const page = await pageContext(db, from);
  if (!Object.keys(page.tools).length || !PAGE_NAMES[page.path]) return null;
  return { page: from, label: `${PAGE_NAMES[page.path]} · ${page.selection}` };
}

export default async function RadarPage({ searchParams }: { searchParams: Promise<Query> }) {
  const from = one(await searchParams, 'from');
  if (!radarEnabled()) return <main id="content">
    <PageHead title="AI Radar" />
    <section className="panel"><h2>AI Radar is not set up</h2>
      <p>It needs <code>OPENROUTER_API_KEY</code> on the server (see the README).</p></section>
  </main>;
  const { db, kind } = await currentDataset();
  return <main id="content" className="radar-page">
    <PageHead title="AI Radar" data />
    <RadarApp data={kind} here={from && db ? await here(db, safePage(from)) : null} voice={voiceEnabled()}
      defaultVoice={VOICES.find(item => item.id === voiceId())?.key ?? null} />
  </main>;
}
