// The intake gate (docs/data-pipeline-plan.md §3, §4 and §6). Every record of a load gets one outcome with a reason,
// cheapest check first, before anything is stored or sent to the AI:
//   seen      this source and id are already stored (as a job, or as a short record): the same job again
//   not_it    the title says it is not IT (config/it-titles.csv): kept as a short record only
//   linked    the same job came from another source: kept as a short record pointing at the job we have
//   to_check  unsure whether another source has it: stored as new, listed for a person to look at
//   new       everything else
// The ladder that decides "the same job from another source" is a set of pure functions, tested without a database.

import type { Connection } from '../data/db';
import { normalize } from '../taxonomy/normalize';
import { classifyTitle, type TitleRules } from './rules/it-titles';

/** What the gate needs to know about a record, whatever source it comes from. */
export type GateJob = {
  id: string;
  source: string;
  externalId: string;
  url: string | null;
  title: string;
  text: string;
  /** ISO timestamp. */
  createdAt: string;
  company: { name: string; uid: string | null };
  cantons: string[];
};

/** A stored job of another source, as far as matching needs it. */
export type KnownJob = {
  id: string;
  source: string;
  url: string | null;
  title: string;
  company_name: string;
  company_uid: string | null;
  created_at: Date | string;
  cantons: string[];
};

export type Outcome = 'seen' | 'seen_link' | 'not_it' | 'linked' | 'to_check' | 'new';
export type Decision = { job: GateJob; outcome: Outcome; reason: string; twin: string | null };

/** The same company and title this many days apart or less, with a place in common, is the same job. */
export const SAME_JOB_DAYS = 14;
/** The same company and title more than this many days apart is a new posting: a place that is hard to fill is a fact about the market. */
export const REPOST_DAYS = 60;
/** The share of shared five-word sequences from which two texts are the same posting. */
export const SAME_TEXT = 0.85;
/** Shorter texts are not compared: a few sentences say too little. */
const MIN_SHINGLES = 20;

// Keys ------------------------------------------------------------------------------------------------------

/**
 * The address of the posting without query and fragment, the host in lower case without `www.`, a trailing slash ignored.
 * Null when the address cannot say which posting it is: a bare host, or a page that the query picks the posting for.
 */
export function urlKey(raw: string | null): string | null {
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const path = url.pathname.replace(/\/+$/, '');
  const segments = path.split('/').filter(Boolean);
  if (!segments.length) return null;
  if (url.search && !/\d/.test(segments[segments.length - 1])) return null;
  return `${url.hostname.toLowerCase().replace(/^www\./, '')}${path.toLowerCase()}`;
}

const LEGAL_FORMS = new Set(['ag', 'gmbh', 'sa', 'sarl', 'sagl', 'ltd', 'limited', 'inc', 'llc', 'kg', 'se', 'cie', 'co', 'schweiz', 'suisse', 'svizzera', 'switzerland', 'ch']);

/** The company by its CHE number when it has one, otherwise by its name without case, accents and legal forms. Null when neither is usable. */
export function companyKey(company: { name: string; uid: string | null }): string | null {
  const uid = company.uid?.replace(/\D/g, '');
  if (uid && uid.length >= 9) return `uid:${uid}`;
  const name = normalize(company.name).split(' ').filter(word => word && !LEGAL_FORMS.has(word)).join(' ');
  return name ? `name:${name}` : null;
}

/** Every key a company can be found by: its CHE number and its name. */
const companyKeys = (company: { name: string; uid: string | null }) =>
  [companyKey(company), companyKey({ name: company.name, uid: null })].filter((key): key is string => key !== null);

/** Two companies are the same when their CHE numbers match, or, when either lacks one, their names. */
export function sameCompany(a: { name: string; uid: string | null }, b: { name: string; uid: string | null }) {
  const [ka, kb] = [companyKey(a), companyKey(b)];
  if (ka && kb && ka.startsWith('uid:') && kb.startsWith('uid:')) return ka === kb;
  const [na, nb] = [companyKey({ name: a.name, uid: null }), companyKey({ name: b.name, uid: null })];
  return Boolean(na && nb && na === nb);
}

const words = (text: string) => normalize(text).split(' ').filter(Boolean);

/** The set of five-word sequences of a text. */
export function shingles(text: string, size = 5) {
  const list = words(text);
  const set = new Set<string>();
  for (let index = 0; index + size <= list.length; index++) set.add(list.slice(index, index + size).join(' '));
  return set;
}

/** The share of shared five-word sequences, out of the smaller text; null when either text is too short to judge. */
export function textSimilarity(a: string, b: string): number | null {
  const [sa, sb] = [shingles(a), shingles(b)];
  if (sa.size < MIN_SHINGLES || sb.size < MIN_SHINGLES) return null;
  let shared = 0;
  for (const item of sa) if (sb.has(item)) shared++;
  return shared / Math.min(sa.size, sb.size);
}

const titleSimilarity = (a: string, b: string) => {
  const [wa, wb] = [new Set(words(a)), new Set(words(b))];
  const union = new Set([...wa, ...wb]).size;
  return union ? [...wa].filter(word => wb.has(word)).length / union : 0;
};

const daysApart = (a: Date | string, b: Date | string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86_400_000;
const sharePlace = (a: string[], b: string[]) => !a.length || !b.length || a.some(canton => b.includes(canton));

// The ladder -------------------------------------------------------------------------------------------------

export type Match =
  | { kind: 'same'; rule: 'url' | 'title' | 'text'; twin: string }
  | { kind: 'unsure'; reason: string; twin: string }
  | { kind: 'new' };

/**
 * Is this job one that another source already gave us? The first rule that applies decides:
 *  1. the same address;
 *  2. the same company and title, created within 14 days of each other, a canton in common (or none known);
 *  3. the same company and title, but the dates or places do not fit: the texts decide (85 % shared);
 *  4. the same company, another title: the same text is unsure, and so is a very similar title in the same days.
 * Beyond 60 days between the two, a posting is a new one. `known` holds jobs of other sources only.
 */
export function matchKnown(job: GateJob, known: KnownJob[], textOf: (id: string) => string | undefined): Match {
  const key = urlKey(job.url);
  if (key) {
    const hit = known.find(other => urlKey(other.url) === key);
    if (hit) return { kind: 'same', rule: 'url', twin: hit.id };
  }
  const title = normalize(job.title);
  let unsure: Match | null = null;
  const sorted = known
    .filter(other => sameCompany(job.company, { name: other.company_name, uid: other.company_uid }))
    .map(other => ({ other, days: daysApart(job.createdAt, other.created_at) }))
    .filter(({ days }) => days <= REPOST_DAYS)
    .sort((a, b) => a.days - b.days);
  for (const { other, days } of sorted) {
    const fits = days <= SAME_JOB_DAYS && sharePlace(job.cantons, other.cantons);
    if (normalize(other.title) === title) {
      if (fits) return { kind: 'same', rule: 'title', twin: other.id };
      const theirs = textOf(other.id);
      const similarity = theirs === undefined ? null : textSimilarity(job.text, theirs);
      if (similarity !== null && similarity >= SAME_TEXT) return { kind: 'same', rule: 'text', twin: other.id };
      continue;
    }
    const theirs = textOf(other.id);
    const similarity = theirs === undefined ? null : textSimilarity(job.text, theirs);
    if (!unsure && similarity !== null && similarity >= SAME_TEXT) unsure = { kind: 'unsure', reason: 'same company, same text, another title', twin: other.id };
    else if (!unsure && fits && titleSimilarity(job.title, other.title) >= 0.75) unsure = { kind: 'unsure', reason: 'same company, a very similar title', twin: other.id };
  }
  return unsure ?? { kind: 'new' };
}

// The gate ---------------------------------------------------------------------------------------------------

/** Gives every record of one source its outcome. Reads the database, writes nothing. */
export async function gate(db: Connection, source: string, jobs: GateJob[], rules: TitleRules): Promise<Decision[]> {
  const ids = jobs.map(job => job.id);
  const stored = new Set((await db.query<{ id: string }>('SELECT id FROM radar_jobs WHERE id = ANY($1::text[])', [ids])).rows.map(row => row.id));
  const linked = new Set((await db.query<{ external_id: string }>(
    'SELECT external_id FROM radar_job_links WHERE source = $1 AND external_id = ANY($2::text[])', [source, jobs.map(job => job.externalId)])).rows.map(row => row.external_id));

  const decisions = new Map<string, Decision>();
  const open: GateJob[] = [];
  for (const job of jobs) {
    if (stored.has(job.id)) decisions.set(job.id, { job, outcome: 'seen', reason: 'this source and id are stored', twin: null });
    else if (linked.has(job.externalId)) decisions.set(job.id, { job, outcome: 'seen_link', reason: 'known as a short record', twin: null });
    else open.push(job);
  }

  const afterTitle: GateJob[] = [];
  for (const job of open) {
    const title = classifyTitle(job.title, rules);
    if (title.verdict === 'not_it') decisions.set(job.id, { job, outcome: 'not_it', reason: `title: ${title.term}`, twin: null });
    else afterTitle.push(job);
  }

  if (afterTitle.length) {
    const known = (await db.query<KnownJob>(
      `SELECT j.id, j.source, j.url, j.title, j.created_at, c.name AS company_name, c.uid AS company_uid,
         coalesce((SELECT array_agg(l.canton) FROM radar_job_locations l WHERE l.job_id = j.id), '{}') AS cantons
       FROM radar_jobs j JOIN radar_companies c ON c.id = j.company_id
       WHERE j.source <> $1 AND NOT j.deleted`, [source])).rows;
    const wanted = new Set(afterTitle.flatMap(job => companyKeys(job.company)));
    const near = known.filter(other => companyKeys({ name: other.company_name, uid: other.company_uid }).some(key => wanted.has(key)));
    const texts = new Map((near.length
      ? (await db.query<{ id: string; text_clean: string | null }>('SELECT id, text_clean FROM radar_jobs WHERE id = ANY($1::text[])', [near.map(other => other.id)])).rows
      : []).map(row => [row.id, row.text_clean ?? undefined] as const));
    for (const job of afterTitle) {
      const match = matchKnown(job, known, id => texts.get(id));
      decisions.set(job.id, match.kind === 'same' ? { job, outcome: 'linked', reason: match.rule, twin: match.twin }
        : match.kind === 'unsure' ? { job, outcome: 'to_check', reason: match.reason, twin: match.twin }
          : { job, outcome: 'new', reason: 'not known', twin: null });
    }
  }
  return jobs.map(job => decisions.get(job.id)!);
}

export type Funnel = { arrived: number; invalid: number; repeated: number; known: number; not_it: number; linked: number; to_check: number; new: number };

/** The numbers of a load, in the order a record can leave it. `arrived` counts the file's records, `invalid` those the adapter refused. */
export function funnel(decisions: Decision[], arrived: number, invalid: number, repeated: number): Funnel {
  const count = (...outcomes: Outcome[]) => decisions.filter(decision => outcomes.includes(decision.outcome)).length;
  return { arrived, invalid, repeated, known: count('seen', 'seen_link'), not_it: count('not_it'), linked: count('linked'), to_check: count('to_check'), new: count('new') };
}

type LinkOutcome = 'linked' | 'not_it' | 'to_check';

/** Writes the short records of a load (call after the jobs are stored, so that a "to check" row can point at its job). */
export async function writeLinks(db: Connection, source: string, runId: string, asOf: string, decisions: Decision[]) {
  const rows = decisions.filter(decision => decision.outcome === 'linked' || decision.outcome === 'not_it' || decision.outcome === 'to_check').map(decision => ({
    source, external_id: decision.job.externalId, outcome: decision.outcome as LinkOutcome, reason: decision.reason,
    job_id: decision.outcome === 'linked' ? decision.twin : decision.outcome === 'to_check' ? decision.job.id : null,
    twin_id: decision.outcome === 'to_check' ? decision.twin : null,
    url: decision.job.url, title: decision.job.title, company_name: decision.job.company.name, created_at: decision.job.createdAt, run_id: runId,
  }));
  for (let start = 0; start < rows.length; start += 500) {
    await db.query(
      `INSERT INTO radar_job_links(source, external_id, outcome, reason, job_id, twin_id, url, title, company_name, created_at, first_seen, last_seen, run_id)
       SELECT source, external_id, outcome, reason, job_id, twin_id, url, title, company_name, created_at, $2::date, $2::date, run_id
       FROM jsonb_to_recordset($1::jsonb) AS t(source text, external_id text, outcome text, reason text, job_id text, twin_id text, url text,
         title text, company_name text, created_at timestamptz, run_id text)
       ON CONFLICT (source, external_id) DO UPDATE SET last_seen = GREATEST(radar_job_links.last_seen, excluded.last_seen), run_id = excluded.run_id`,
      [JSON.stringify(rows.slice(start, start + 500)), asOf]);
  }
  const again = decisions.filter(decision => decision.outcome === 'seen_link').map(decision => decision.job.externalId);
  if (again.length) {
    await db.query('UPDATE radar_job_links SET last_seen = GREATEST(last_seen, $3::date) WHERE source = $1 AND external_id = ANY($2::text[])', [source, again, asOf]);
  }
  return rows.length;
}
