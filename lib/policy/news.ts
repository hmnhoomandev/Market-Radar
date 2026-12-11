import type { PolicyRules } from '../monitor-settings';
import { policyMatch } from './selection';
import sources from './sources.json';
import baseline from './baseline.json';
import snapshot from './snapshot.json';

export const topics = {
  rules: 'Permits & policy',
  work: 'Employment',
  training: 'Education & language',
  statistics: 'Population & arrivals',
  integration: 'Reception & integration',
} as const;

export type Topic = keyof typeof topics;
export type News = { source: string; date: string; topic: Topic; priority: boolean; title: string; url: string; note?: string };

export const policySources = sources;
export const sourceById = new Map(sources.map(source => [source.id, source]));
export const policySnapshot = snapshot as {
  checkedAt: string | null;
  checks: Record<string, { status: 'ok' | 'partial' | 'error'; found: number }>;
  items: News[];
  selection?: { hidden: string[]; priority: string[] };
};

export function newsSelection(item: News, rules: PolicyRules) {
  const source = sourceById.get(item.source);
  return policyMatch([item.title, item.note, source?.name, source?.geo, topics[item.topic]].join(' '), rules);
}

export function policyNews(today = new Date().toISOString().slice(0, 10), days = 365, archive = policySnapshot, rules?: PolicyRules) {
  const lower = new Date(`${today}T00:00:00Z`);
  lower.setUTCDate(lower.getUTCDate() - days + 1);
  const since = lower.toISOString().slice(0, 10);
  const articleKey = (item: News) => item.source === 'sem'
    ? item.url.match(/\/newnsb\/([\w-]+)\/?$/)?.[1] ?? item.url : item.url;
  const hidden = new Set(archive.selection?.hidden);
  const priority = new Set(archive.selection?.priority);
  const unique = new Map([...archive.items, ...baseline as News[]].map(item => [articleKey(item), item]));
  return [...unique.values()].filter(item => {
    const source = sourceById.get(item.source);
    if ((rules ? !newsSelection(item, rules).visible : hidden.has(item.url)) || !source || item.date < since || item.date > today || !Object.hasOwn(topics, item.topic)) return false;
    try {
      const link = new URL(item.url);
      return link.protocol === 'https:' && !link.username && !link.password &&
        link.hostname.replace(/^www\./, '') === new URL(source.url).hostname.replace(/^www\./, '');
    } catch {
      return false;
    }
  })
    .map(item => (rules ? newsSelection(item, rules).priority : priority.has(item.url)) ? { ...item, priority: true } : item)
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

export function policyHighlights(days = 30, limit = 3, archive = policySnapshot, end?: string, rules?: PolicyRules) {
  return policyNews(end, days, archive, rules).sort((a, b) => Number(b.priority) - Number(a.priority)).slice(0, limit);
}

export function policyText(items: News[]) {
  return items.length ? ['Policy and integration updates', ...items.map(item =>
    `${item.date} · ${sourceById.get(item.source)?.name} · ${item.title}\n${item.url}`)].join('\n') : '';
}

export async function latestPolicySnapshot() {
  if (!process.env.VERCEL && process.env.POLICY_REMOTE !== '1') return policySnapshot;
  try {
    const response = await fetch('https://github.com/hmnhoomandev/Market-Radar/releases/download/policy-feed/policy-snapshot.json', {
      next: { revalidate: 3600 }, signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) return policySnapshot;
    const data = await response.json() as typeof policySnapshot;
    if (!data.checkedAt || !Array.isArray(data.items) || !data.checks) return policySnapshot;
    return data;
  } catch {
    return policySnapshot;
  }
}
