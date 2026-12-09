// Location rule (plan §6, docs/data-model.md §3 `radar_job_locations`): one row per distinct canton with the
// number of x28 geolocations in it. The canton of the first known geolocation is primary.

export type LocationRow = { canton: string; n_locations: number; is_primary: boolean };

export function jobLocations(cantons: string[], known: ReadonlySet<string>): { rows: LocationRow[]; unknown: string[] } {
  const counts = new Map<string, number>();
  const unknown: string[] = [];
  for (const canton of cantons) {
    if (known.has(canton)) counts.set(canton, (counts.get(canton) ?? 0) + 1);
    else unknown.push(canton);
  }
  const rows = [...counts].map(([canton, n_locations], index) => ({ canton, n_locations, is_primary: index === 0 }));
  return { rows, unknown };
}
