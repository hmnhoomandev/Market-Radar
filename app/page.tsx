import { roleCatalog } from '../lib/roles';
import Shell from './shell';
import Overview from './overview';
import { loadDataset } from './data';
import type { Query } from '../lib/analytics';

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const { mode, rows } = await loadDataset(query);
  const targetRoles = (await roleCatalog()).filter(family => family.enabled).map(family => family.name);
  return <Shell path="/" mode={mode}><Overview rows={rows} query={{ ...query, dataset: mode }} mode={mode} targetRoles={targetRoles} /></Shell>;
}
