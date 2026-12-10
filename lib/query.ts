// URL query helpers shared by the pages and the metric filter.

export type Query = Record<string, string | string[] | undefined>;

/** The first value of a parameter, or ''. */
export const one = (query: Query, key: string) => {
  const value = query[key];
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
};

/** Every value of a parameter. */
export const many = (query: Query, key: string) => {
  const value = query[key];
  return Array.isArray(value) ? value : value ? [value] : [];
};

/** A path with the query and the changes applied; empty values are left out. */
export function url(path: string, query: Query, changes: Query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, ...changes })) {
    for (const item of Array.isArray(value) ? value : [value]) if (item) params.append(key, item);
  }
  return params.size ? path + '?' + params : path;
}

/** The parameters of a request URL, every value of each, as the pages receive them. */
export function searchQuery(params: URLSearchParams): Query {
  const query: Query = {};
  for (const key of new Set(params.keys())) query[key] = params.getAll(key);
  return query;
}
