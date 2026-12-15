// Invented Headcount Labs records and a fake service that never leaves the machine (plan D12).

import { placeLookup } from '../lib/sources/csv/adapter';
import type { FetchLike } from '../lib/sources/headcountlabs/client';

export const lookup = placeLookup(
  [{ code: 'ZH', labels: ['Zürich', 'Zurich'] }, { code: 'BE', labels: ['Bern'] }, { code: 'GE', labels: ['Genève', 'Geneva'] }, { code: 'VD', labels: ['Vaud'] }],
  [{ place: 'Winterthur', canton: 'ZH' }, { place: 'Lausanne', canton: 'VD' }]);

export const known = (value: unknown) => ({ state: 'known', value });
export const words = (seed: string) => Array.from({ length: 60 }, (_, index) => `${seed}${index}`).join(' ');

export type RecordOptions = {
  title?: string; employer?: string; text?: string | null; city?: string; region?: string; posted?: string | null; firstSeen?: string;
  updated?: string; currentness?: string; status?: string; arrangement?: string; abroad?: string[];
};

export function record(n: number, options: RecordOptions = {}) {
  const posted = options.posted === undefined ? '2026-11-20T08:00:00Z' : options.posted;
  return {
    job_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    currentness: options.currentness ?? 'current',
    employer_name: known(options.employer ?? `Fiktiv ${n} AG`),
    title: known(options.title ?? `Software Engineer ${n}`),
    description: options.text === null ? { state: 'extraction_failed' } : known(options.text ?? words(`stelle${n}x`)),
    work_arrangement: known(options.arrangement ?? 'hybrid'),
    locations: [{ state: 'known', value: { city: options.city ?? 'Zurich', region: options.region ?? 'Zürich (de)', country: 'CH' } },
      ...(options.abroad ?? []).map(country => ({ state: 'known', value: { city: 'Far', country } }))],
    job_first_seen_at: options.firstSeen ?? '2026-12-01T00:00:00Z',
    job_updated_at: options.updated ?? '2026-12-10T00:00:00Z',
    postings: [{ posting_status: options.status ?? 'listed', source_posted_at: posted, posting_url: known(`https://jobs.example.test/${n}`) }],
  };
}

type Answer = { status?: number; records?: unknown[]; next?: string | null; code?: string; headers?: Record<string, string> };

/** Answers in order; the requests it saw are kept. After the last answer it sends an empty last page. */
export function fakeApi(answers: Answer[]) {
  const seen: { url: URL; authorization: string }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const answer = answers[seen.length] ?? {};
    seen.push({ url: new URL(url), authorization: init.headers.Authorization });
    const status = answer.status ?? 200;
    const headers = answer.headers ?? {};
    return {
      ok: status === 200, status, headers: { get: (name: string) => headers[name] ?? null },
      json: async () => status === 200 ? { data: answer.records ?? [], next_cursor: answer.next ?? null, snapshot_watermark: '2026-12-14T23:00:00.000Z' }
        : { error: { code: answer.code ?? 'invalid_request' } },
    };
  };
  return { fetchImpl, seen };
}

export const noWait = async () => undefined;
