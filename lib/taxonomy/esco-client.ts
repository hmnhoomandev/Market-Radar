// Client for the public ESCO API (https://ec.europa.eu/esco/api), as verified on 2026-12-09
// (docs/mvp-plan.md §4.1):
// - /resource/{occupation|skill}?isInScheme=…&limit=100&offset=N pages through a scheme; offset is a PAGE
//   index. Each record carries all languages, alternative labels and links.
// - Some pages fail with HTTP 500 "More than one value found for field 'hasSkillType'". The record order
//   also changes with the page size, so a failing page cannot be split into smaller pages reliably.
//   Instead the sync lists every URI through /search (fast, small) and fetches the missing records with
//   /resource/{kind}?uris=…&uris=….
// - A few records fail on their own with that error. /resource/concept?uri=… still returns them, with labels,
//   description, code and schemes, but without skill type, reuse level, ISCO link or occupation-skill links.
// - The occupation scheme also contains the ISCO groups, as records with an /isco/C… URI.

export type EscoKind = 'occupation' | 'skill';
export const ESCO_BASE = 'https://ec.europa.eu/esco/api';
export const escoSchemes: Record<EscoKind, string> = {
  occupation: 'http://data.europa.eu/esco/concept-scheme/occupations',
  skill: 'http://data.europa.eu/esco/concept-scheme/skills',
};

type Link = { uri: string; title?: string; code?: string; skillType?: string };
export type EscoRecord = {
  uri: string;
  className?: string;
  code?: string;
  status?: string;
  preferredLabel?: Record<string, string>;
  alternativeLabel?: Record<string, string[]>;
  description?: Record<string, { literal?: string }>;
  _links?: Record<string, Link | Link[] | undefined>;
};

export type EscoFailure = { request: string; status: number; message: string };
export type Result<T> = { ok: true; value: T } | { ok: false; failure: EscoFailure };
export type Fetcher = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;

export type EscoClientOptions = {
  fetch?: Fetcher;
  base?: string;
  timeoutMs?: number;
  /** Attempts after the first one, for network errors, timeouts, 429 and 502–504. */
  retries?: number;
  /** Pause between requests, to keep the load on the public service low. */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const transient = new Set([429, 502, 503, 504]);
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

export function links(record: EscoRecord, name: string): Link[] {
  const value = record._links?.[name];
  return value ? (Array.isArray(value) ? value : [value]) : [];
}

export function escoClient(options: EscoClientOptions = {}) {
  const fetcher: Fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const base = options.base ?? ESCO_BASE;
  const sleep = options.sleep ?? wait;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const retries = options.retries ?? 2;
  const pauseMs = options.pauseMs ?? 250;
  let requests = 0;

  async function get(path: string, params: [string, string][]): Promise<Result<Record<string, unknown>>> {
    const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
    const url = `${base}${path}?${query}`;
    const request = `${path}?${params.filter(([key]) => key !== 'uris').map(([key, value]) => `${key}=${value}`).join('&')}`
      + (params.some(([key]) => key === 'uris') ? ` (${params.filter(([key]) => key === 'uris').length} uris)` : '');
    let last: EscoFailure = { request, status: 0, message: 'not attempted' };
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (requests++ > 0) await sleep(attempt ? pauseMs * 8 * attempt : pauseMs);
      try {
        const response = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
        if (response.ok) return { ok: true, value: await response.json() as Record<string, unknown> };
        const text = await response.text().catch(() => '');
        let message = text.slice(0, 300);
        try { message = String((JSON.parse(text) as { message?: string }).message ?? message); } catch { /* keep the text */ }
        last = { request, status: response.status, message };
        if (!transient.has(response.status)) break;
      } catch (error) {
        last = { request, status: 0, message: error instanceof Error ? error.message : String(error) };
      }
    }
    return { ok: false, failure: last };
  }

  const records = (body: Record<string, unknown>) => typeof body.uri === 'string'
    ? [body as EscoRecord]
    : Object.values((body._embedded ?? {}) as Record<string, EscoRecord>).filter(record => typeof record?.uri === 'string');

  return {
    get requests() { return requests; },

    /** One page of a scheme. `page` is the page index (ESCO calls it offset). */
    async page(kind: EscoKind, page: number, limit: number): Promise<Result<{ total: number; records: EscoRecord[] }>> {
      const result = await get(`/resource/${kind}`, [
        ['isInScheme', escoSchemes[kind]], ['language', 'en'], ['limit', String(limit)], ['offset', String(page)],
      ]);
      return result.ok ? { ok: true, value: { total: Number(result.value.total ?? 0), records: records(result.value) } } : result;
    },

    /** One page of URIs from the search index, which lists concepts only (no ISCO groups, no skill groups). */
    async searchUris(kind: EscoKind, page: number, limit: number): Promise<Result<{ total: number; uris: string[] }>> {
      const result = await get('/search', [
        ['language', 'en'], ['type', kind], ['limit', String(limit)], ['offset', String(page)], ['full', 'false'],
      ]);
      if (!result.ok) return result;
      const found = ((result.value._embedded as { results?: { uri?: string }[] } | undefined)?.results ?? [])
        .map(item => item.uri).filter((uri): uri is string => typeof uri === 'string');
      return { ok: true, value: { total: Number(result.value.total ?? 0), uris: found } };
    },

    /** Several records by URI in one request. The ISCO groups are fetched through the occupation resource. */
    async byUris(kind: EscoKind, uris: string[]): Promise<Result<EscoRecord[]>> {
      const result = await get(`/resource/${kind}`, [...uris.map(uri => ['uris', uri] as [string, string]), ['language', 'en']]);
      return result.ok ? { ok: true, value: records(result.value) } : result;
    },

    /** One record through the generic concept resource: the fallback for records that fail with HTTP 500. */
    async concept(uri: string): Promise<Result<EscoRecord | null>> {
      const result = await get('/resource/concept', [['uri', uri], ['language', 'en']]);
      return result.ok ? { ok: true, value: records(result.value).find(record => record.uri === uri) ?? null } : result;
    },
  };
}

export type EscoClient = ReturnType<typeof escoClient>;
