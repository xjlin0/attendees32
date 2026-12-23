/** A query string without one of its parameters, and what that parameter held. Null when absent. */
export const withoutParam = (search: string, name: string) => {
  const params = new URLSearchParams(search);
  if (!params.has(name)) return null;
  const value = params.get(name);
  params.delete(name);
  const query = params.toString();
  return { value, search: query ? `?${query}` : '' };
};
