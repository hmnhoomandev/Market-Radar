// Readable, stable text ids (docs/data-model.md §1). Configuration files in Git refer to these ids, and they
// survive a database rebuild.

const escoConcept = /^http:\/\/data\.europa\.eu\/esco\/(occupation|skill)\/([A-Za-z0-9][A-Za-z0-9.-]*)$/;
const escoIsco = /^http:\/\/data\.europa\.eu\/esco\/isco\/C(\d{1,4})$/;

/** `http://data.europa.eu/esco/occupation/<uuid>` → `esco:<uuid>`; the same for skills. */
export function escoId(uri: string) {
  const match = escoConcept.exec(uri);
  if (!match) throw new Error(`Not an ESCO occupation or skill URI: ${uri}`);
  return `esco:${match[2]}`;
}

/** `http://data.europa.eu/esco/isco/C2511` → `2511`. */
export function iscoCode(uri: string) {
  const match = escoIsco.exec(uri);
  if (!match) throw new Error(`Not an ESCO ISCO group URI: ${uri}`);
  return match[1];
}

function sourceId(source: string, externalId: string | number) {
  const value = String(externalId).trim();
  if (!/^[a-z0-9]+$/.test(source) || !value) throw new Error(`Invalid source id: ${source}:${value}`);
  return `${source}:${value}`;
}

export const jobId = (source: 'x28', externalId: string | number) => sourceId(source, externalId);
export const companyId = (source: 'x28', externalId: string | number) => sourceId(source, externalId);
