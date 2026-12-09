import type { InputRow, RawRow } from './imports';

type ObjectRow = Record<string, unknown>;
const object = (value: unknown): ObjectRow => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectRow : {};
const items = (value: unknown) => Array.isArray(value) ? value : [];
const string = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export const workbookColumns: Record<string, string> = {
  'Position': 'title', 'Unternehmen': 'employer', 'Berufsgruppen': 'vendorOccupation',
  'Bundesland/Kanton': 'employerCanton', 'Einsatzort': 'city', 'Anzeigen-Sprache': 'language',
  'Erscheinungstag': 'date', 'Position-ID': 'externalId', 'Anzeigen-ID': 'advertReference',
  'Beschäftigungsart': 'employmentType', 'Anzeigen-Text': 'description',
  'Datum zuletzt gefunden (Firmen-Website)': 'lastObserved', 'NAF-Code': 'industryCode',
};

export function vendorWorkbookRow(cells: RawRow): RawRow {
  const result = Object.fromEntries(Object.entries(workbookColumns).map(([header, field]) => [field,cells[header] ?? '']));
  const cityCantons: Record<string,string> = { lausanne:'VD', nyon:'VD', geneve:'GE', geneva:'GE', zurich:'ZH', winterthur:'ZH', basel:'BS', bern:'BE', berne:'BE', lugano:'TI' };
  result.locations = (result.city ?? '').split(/[,;/]/).map(part => {
    const term = part.trim().replace(/^(?:CH-)?\d{4}\s+/i,'');
    const canonical = term.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
    return cityCantons[canonical] ?? (/^[A-Z]{2}$/.test(term) ? term : '');
  }).filter(Boolean).join('; ');
  result.dateBasis = 'Supplier publication date';
  return result;
}

export function vendorJsonRows(input: unknown): InputRow[] | null {
  const payload = object(input);
  if (!Array.isArray(payload.jobs)) return null;
  return payload.jobs.flatMap((value, index) => {
    const job = object(value);
    if (job.deleted === true) return [];
    const metadata = items(job.metadata).map(object);
    const relevant = (type: string) => metadata.filter(item => item.type === type).map(item => string(item.name)).filter(Boolean);
    const location = items(job.geolocations).map(object).filter(item => string(item.country).toUpperCase() === 'CH');
    return [{
      reference: `jobs[${index}]`,
      cells: {
        title: string(job.title), employer: string(object(job.company).name), externalId: string(job.id),
        date: string(job.created), dateBasis: 'Supplier creation timestamp', city: string(job.location), locations: location.map(item => string(item.province)).filter(Boolean).join('; '),
        language: string(job.language), skills: relevant('SKILL').join('; '),
        languageRequirements: relevant('LANGUAGE_SKILL').join('; '), vendorOccupation: relevant('JOB').join('; '),
        description: string(job.plaincontent), lastObserved: string(job.updated),
        workload: [object(job.workquota).minimum,object(job.workquota).maximum].filter(value => typeof value === 'number' && value >= 0 && value <= 100).join('–'),
      },
    }];
  });
}
