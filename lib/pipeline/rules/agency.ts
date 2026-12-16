// Agency rule (plan §6, docs/data-model.md §4 `via_agency`): the x28 flag, then the company name in the agency
// list, then an agency phrase in the cleaned text. The first rule that applies is recorded as the reason.

import type { CompanyAgencyReason, JobAgencyReason } from '../../domain/vocabulary';
import { normalize } from '../../taxonomy/normalize';

/** Normalised agency names and phrases, as stored in radar_agencies.name_norm and radar_agency_phrases.phrase_norm. */
export type AgencyLists = { names: string[]; phrases: string[] };

const contains = (haystackNorm: string, needleNorm: string) => needleNorm !== '' && ` ${haystackNorm} `.includes(` ${needleNorm} `);

export function companyAgencyReason(company: { agencyFlag: boolean; name: string }, lists: AgencyLists): CompanyAgencyReason | null {
  if (company.agencyFlag) return 'source_flag';
  const name = normalize(company.name);
  return lists.names.some(agency => contains(name, agency)) ? 'agency_list' : null;
}

/** The first agency phrase found in the text, or null. */
export function agencyPhrase(text: string, lists: AgencyLists) {
  const norm = normalize(text);
  return lists.phrases.find(phrase => contains(norm, phrase)) ?? null;
}

export function jobAgencyReason(companyReason: CompanyAgencyReason | null, text: string, lists: AgencyLists): JobAgencyReason | null {
  return companyReason ?? (agencyPhrase(text, lists) ? 'phrase' : null);
}
