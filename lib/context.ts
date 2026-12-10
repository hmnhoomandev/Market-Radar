// People & policy (docs/insights-plan.md I11): official population statistics and rule changes that explain the
// people Powercoders trains, next to the job market. Human's editorial model from main (lib/editorial.ts) with
// the same rules: every record names an official Swiss federal HTTPS reference; a statistic needs a population,
// a unit, a number and a disclosure check, and a count of fewer than 5 people is suppressed. An editor saves a
// draft, which waits for review; publishing (after opening the reference) shows it to all signed-in staff.

import { randomUUID } from 'node:crypto';
import type { StaffRole } from './auth/staff';
import type { Connection } from './data/db';

export const CONTEXT_PATH = '/policy';
export type ContextCategory = 'statistic' | 'regulation';
export type ContextStatus = 'review' | 'published' | 'archived';
export type ContextRecord = {
  title: string; geography: string; period: string; reference: string; explanation: string;
  /** Statistics only; empty for a rule change. */
  population: string; unit: string; value: string;
};
export type ContextRow = {
  id: string; category: ContextCategory; draft: ContextRecord; published: ContextRecord | null; status: ContextStatus;
  author: string; reviewer: string | null; updated_at: string; published_at: string | null;
};
export type Actor = { id: string; role: StaffRole };

/** Official Swiss federal domains and their subdomains (bfs., sem., fedlex.admin.ch, www.ch.ch). */
export const OFFICIAL_DOMAINS = ['admin.ch', 'ch.ch'];
/** Counts of people below this are shown as suppressed, so no small group can be singled out. */
export const SUPPRESS_BELOW = 5;
export const SUPPRESSED = 'Suppressed';
const LIMITS: Record<keyof ContextRecord, number> = {
  title: 160, geography: 120, period: 120, reference: 500, explanation: 1200, population: 240, unit: 40, value: 20,
};
const PEOPLE_UNITS = ['people', 'persons'];

/** A message the page may show as it is. */
export class ContextError extends Error {}

/** The reference as stored, or null when it is not an official Swiss federal HTTPS address. */
export function officialReference(raw: string): string | null {
  let link: URL;
  try { link = new URL(raw.trim()); } catch { return null; }
  if (link.protocol !== 'https:' || link.username || link.password || link.port) return null;
  const host = link.hostname.toLowerCase();
  return OFFICIAL_DOMAINS.some(domain => host === domain || host.endsWith(`.${domain}`)) ? link.href : null;
}

/** A checked record, or a ContextError that says what is missing. */
export function checkRecord(category: ContextCategory, input: Partial<Record<keyof ContextRecord, string>>, disclosure: boolean): ContextRecord {
  const field = (key: keyof ContextRecord) => {
    const value = (input[key] ?? '').replace(/\s+/g, ' ').trim();
    if (value.length > LIMITS[key]) throw new ContextError(`The ${key} can have at most ${LIMITS[key]} characters.`);
    return value;
  };
  const record: ContextRecord = {
    title: field('title'), geography: field('geography'), period: field('period'), reference: field('reference'),
    explanation: field('explanation'), population: '', unit: '', value: '',
  };
  if (!record.title || !record.geography || !record.period || !record.explanation) {
    throw new ContextError('Enter a title, a geography, a reference period and an explanation.');
  }
  const reference = officialReference(record.reference);
  if (!reference) throw new ContextError('The reference must be an official Swiss federal HTTPS address (admin.ch or ch.ch).');
  record.reference = reference;
  if (category === 'regulation') return record;

  record.population = field('population');
  record.unit = field('unit');
  record.value = field('value').replace(/[’'\s]/g, '');
  if (!record.population || !record.unit || !/^\d+(\.\d+)?$/.test(record.value)) {
    throw new ContextError('A statistic needs a population, a unit and a number of 0 or more.');
  }
  if (!disclosure) throw new ContextError('Confirm the disclosure check: the number is a published aggregate about no identifiable person.');
  if (PEOPLE_UNITS.includes(record.unit.toLowerCase()) && Number(record.value) < SUPPRESS_BELOW) record.value = SUPPRESSED;
  return record;
}

const requireEditor = (actor: Actor) => {
  if (actor.role !== 'editor') throw new ContextError('Only editors can change People & policy.');
};

/** Published records for everyone signed in; editors also get drafts and archived records. */
export async function listContext(db: Connection, editor: boolean): Promise<ContextRow[]> {
  const person = (column: string) => `coalesce((SELECT s.email FROM radar_staff s WHERE s.id = c.${column}),
    CASE WHEN c.${column} = 'local' THEN 'Local editor' WHEN c.${column} IS NULL THEN NULL ELSE 'former staff member' END)`;
  return (await db.query<ContextRow>(`SELECT c.id, c.category, c.draft, c.published, c.status,
      ${person('author_id')} AS author, ${person('reviewer_id')} AS reviewer,
      c.updated_at::text AS updated_at, c.published_at::text AS published_at
    FROM radar_context c ${editor ? '' : 'WHERE c.published IS NOT NULL'}
    ORDER BY c.published_at DESC NULLS LAST, c.updated_at DESC, c.id`)).rows;
}

/**
 * Saves a draft for review: a new record, or a change to one. A published version stays visible until the change
 * is published, unless the category changes.
 */
export async function saveContext(db: Connection, actor: Actor, item: { id?: string; category: ContextCategory; input: Partial<ContextRecord>; disclosure: boolean }) {
  requireEditor(actor);
  const record = checkRecord(item.category, item.input, item.disclosure);
  if (item.id) {
    const changed = await db.query<{ id: string }>(`UPDATE radar_context SET draft = $3, status = 'review', updated_at = now(),
        category = $2, published = CASE WHEN category = $2 THEN published END, author_id = $4
      WHERE id = $1 RETURNING id`, [item.id, item.category, JSON.stringify(record), actor.id]);
    if (!changed.rows.length) throw new ContextError('This record was deleted in the meantime.');
    return item.id;
  }
  const id = randomUUID();
  await db.query(`INSERT INTO radar_context(id, category, draft, status, author_id) VALUES ($1, $2, $3, 'review', $4)`,
    [id, item.category, JSON.stringify(record), actor.id]);
  return id;
}

/** Publishes a draft in review, once the editor confirms that the record matches its official reference. */
export async function publishContext(db: Connection, actor: Actor, id: string, checked: boolean) {
  requireEditor(actor);
  if (!checked) throw new ContextError('Open the official reference and confirm that the record matches it before publishing.');
  const done = await db.query<{ id: string }>(`UPDATE radar_context SET published = draft, status = 'published', reviewer_id = $2,
      published_at = now(), updated_at = now() WHERE id = $1 AND status = 'review' RETURNING id`, [id, actor.id]);
  if (!done.rows.length) throw new ContextError('Only a draft in review can be published.');
}

/** Takes a record off the page; its draft stays, so it can be changed and published again. */
export async function archiveContext(db: Connection, actor: Actor, id: string) {
  requireEditor(actor);
  const done = await db.query<{ id: string }>(`UPDATE radar_context SET status = 'archived', published = NULL, updated_at = now()
    WHERE id = $1 AND status <> 'archived' RETURNING id`, [id]);
  if (!done.rows.length) throw new ContextError('This record is already archived.');
}

/**
 * Human's two starter records from SEM (main, lib/editorial.ts), as drafts to check against their references.
 * Records already there are left alone; returns how many were added.
 */
export const STARTERS: { id: string; category: ContextCategory; draft: ContextRecord }[] = [
  {
    id: 'sem-status-s-population-2025', category: 'statistic',
    draft: {
      title: 'People with protection status S', geography: 'Switzerland', period: '31 December 2025',
      reference: 'https://www.sem.admin.ch/dam/en/sd-web/Y-BlkEiqoGE6/auslaender-asylstatistik-2025.pdf#page=75',
      explanation: 'Year-end count published by the State Secretariat for Migration in its 2025 annual statistics.',
      population: 'People with temporary protection status S at year end', unit: 'people', value: '71762',
    },
  },
  {
    id: 'sem-status-s-extension-2026', category: 'regulation',
    draft: {
      title: 'Federal Council extends protection status S', geography: 'Switzerland · federal',
      period: 'Decision 19 August 2026 · extension to 4 March 2028',
      reference: 'https://www.sem.admin.ch/en/newnsb/hFEfxUQEMQFg',
      explanation: 'The Federal Council extended status S and Programme S support through 4 March 2028 and announced restrictions for some new applicants. This gives Powercoders a clearer planning horizon for support referrals and training cohorts involving current status S holders.',
      population: '', unit: '', value: '',
    },
  },
];

export async function addStarters(db: Connection, actor: Actor) {
  requireEditor(actor);
  let added = 0;
  for (const item of STARTERS) {
    const record = checkRecord(item.category, item.draft, true);
    const done = await db.query(`INSERT INTO radar_context(id, category, draft, status, author_id) VALUES ($1, $2, $3, 'review', $4)
      ON CONFLICT (id) DO NOTHING RETURNING id`, [item.id, item.category, JSON.stringify(record), actor.id]);
    added += done.rows.length;
  }
  return added;
}

export const missingStarters = (rows: Pick<ContextRow, 'id'>[]) => STARTERS.filter(item => !rows.some(row => row.id === item.id)).length;
