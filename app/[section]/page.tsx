import { notFound } from 'next/navigation';
import Shell from '../shell';
import { Explorer } from '../explorer';
import { loadDataset } from '../data';
import { sections } from '../../lib/navigation';
import type { Query } from '../../lib/analytics';

export default async function Section({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Query> }) {
  const path = '/' + (await params).section;
  const item = sections.flatMap(section => section.items).find(([, href]) => href === path);
  if (!item) notFound();
  const query = await searchParams;
  const { rows, mode } = await loadDataset(query);
  return <Shell path={path} mode={mode}>{path === '/roles' || path === '/skills' || path === '/employers'
    ? <Explorer path={path} query={{ ...query, dataset: mode }} rows={rows} />
    : <><div className="hero"><div><h1>{item[0]}<span>.</span></h1></div></div><section className="panel"><p>This area is being prepared for a later milestone.</p></section></>}
  </Shell>;
}
