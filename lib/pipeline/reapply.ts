// Applies changed team rules to the jobs already stored, without a new load and without the AI: the agency list
// (config/agencies.csv, loaded with `taxonomy sync catalogues`) and everything the resolve step decides, among it the
// decided titles of config/it-titles.csv. A source's own agency flag is never taken away.

import type { Connection } from '../data/db';
import { applyResolution, readFamilies } from './resolve';
import { companyAgencyReason, jobAgencyReason, type AgencyLists } from './rules/agency';
import { readEntryTerms } from './rules/entry-level';
import type { CompanyAgencyReason } from '../domain/vocabulary';

export async function reapplyRules(db: Connection, configDirectory?: string) {
  const entry = await readEntryTerms(configDirectory);
  return db.transaction(async tx => {
    const lists: AgencyLists = {
      names: (await tx.query<{ name_norm: string }>('SELECT name_norm FROM radar_agencies')).rows.map(row => row.name_norm),
      phrases: (await tx.query<{ phrase_norm: string }>('SELECT phrase_norm FROM radar_agency_phrases')).rows.map(row => row.phrase_norm),
    };

    const reasons = new Map<string, CompanyAgencyReason | null>();
    const companies = (await tx.query<{ id: string; name: string; agency_reason: CompanyAgencyReason | null }>(
      'SELECT id, name, agency_reason FROM radar_companies')).rows.flatMap(company => {
      const reason = companyAgencyReason({ name: company.name, agencyFlag: company.agency_reason === 'source_flag' }, lists);
      reasons.set(company.id, reason);
      return reason === company.agency_reason ? [] : [{ id: company.id, agency_reason: reason }];
    });
    await tx.query(
      `UPDATE radar_companies c SET is_agency = t.agency_reason IS NOT NULL, agency_reason = t.agency_reason
       FROM jsonb_to_recordset($1::jsonb) AS t(id text, agency_reason text) WHERE c.id = t.id`, [JSON.stringify(companies)]);

    const rows = (await tx.query<{ id: string; company_id: string; text_clean: string | null; agency_reason: string | null }>(
      'SELECT id, company_id, text_clean, agency_reason FROM radar_jobs')).rows;
    const jobs = rows.flatMap(job => {
      if (job.agency_reason === 'source_flag') return [];
      const reason = jobAgencyReason(reasons.get(job.company_id) ?? null, job.text_clean ?? '', lists);
      return reason === job.agency_reason ? [] : [{ id: job.id, agency_reason: reason }];
    });
    for (let start = 0; start < jobs.length; start += 1000) {
      await tx.query(
        `UPDATE radar_jobs j SET via_agency = t.agency_reason IS NOT NULL, agency_reason = t.agency_reason
         FROM jsonb_to_recordset($1::jsonb) AS t(id text, agency_reason text) WHERE j.id = t.id`,
        [JSON.stringify(jobs.slice(start, start + 1000))]);
    }

    const resolution = await applyResolution(tx, rows.map(row => row.id), { families: await readFamilies(tx), entry });
    return { jobs: rows.length, agency_companies_changed: companies.length, agency_jobs_changed: jobs.length, issues_opened_or_kept: resolution.issues };
  });
}
