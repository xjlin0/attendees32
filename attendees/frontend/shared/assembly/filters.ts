/**
 * The logic behind the three assembly datagrid pages: which request the meet/character/date filters
 * make. Ported from the jQuery + select2 + tempusdominus pages, quirks included.
 */
import { request, type RequestOptions } from '../http';
import { testArraysEqualAfterSort } from '../utilities';

export interface FilterOption {
  slug: string;
  display_name: string;
}

/**
 * `request` for a DevExtreme store. The grid turns an error's `url` into a documentation link, so an
 * `HttpError` would print the whole request there: pass on the message alone.
 *
 * A reply that is not JSON is an error too: an expired session redirects to the sign-in page, which
 * the grid would otherwise take for rows.
 */
export const fetchForGrid = (url: string, options?: RequestOptions): Promise<any> =>
  request(url, options).then(
    (reply) => {
      if (typeof reply === 'string') throw new Error('Unexpected server response');
      return reply;
    },
    (error) => {
      throw new Error(error.body?.detail || (error.status ? `Error ${error.status}` : error.message));
    },
  );

/** A multiple `<select>` reports its choices in the order of its options, not the order of picking. */
export const inOptionOrder = (chosen: string[], options: FilterOption[]): string[] =>
  options.map((o) => o.slug).filter((slug) => chosen.includes(slug));

/** Whether the "all" box is ticked: something is chosen, and it is everything. */
export const allChosen = (chosen: string[], options: FilterOption[]): boolean =>
  testArraysEqualAfterSort(chosen, options.map((o) => o.slug));

/**
 * The legacy page did `select.value = urlParams.getAll('characters')`, which the browser reads as one
 * string: a single `?characters=` preselects that option, several of them preselect nothing.
 */
export const charactersFromUrl = (search: string, options: FilterOption[]): string[] => {
  const wanted = String(new URLSearchParams(search).getAll('characters'));
  return options.some((o) => o.slug === wanted) ? [wanted] : [];
};

const listParams = (params: URLSearchParams, meets: string[], characters: string[]) => {
  meets.forEach((meet) => params.append('meets[]', meet));
  characters.forEach((character) => params.append('characters[]', character));
  return params.toString();
};

/** `null` empties the grid: both a meet and a character are needed. */
export const attendingsUrl = (endpoint: string, meets: string[], characters: string[]): string | null =>
  meets.length && characters.length ? `${endpoint}?${listParams(new URLSearchParams(), meets, characters)}` : null;

/** The date boxes show minutes, so seconds never reach the server. */
const toMinuteISOString = (date: Date): string => new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();

export const attendancesUrl = (
  endpoint: string,
  meets: string[],
  characters: string[],
  start: Date | null,
  finish: Date | null,
): string | null => {
  if (!(start && finish && meets.length && characters.length)) return null;
  const params = new URLSearchParams({ start: toMinuteISOString(start), finish: toMinuteISOString(finish) });
  return `${endpoint}?${listParams(params, meets, characters)}`;
};

/** Three months back to six months ahead, to the minute. */
export const defaultDateRange = (now = new Date()): { start: Date; finish: Date } => {
  const start = new Date(now);
  const finish = new Date(now);
  start.setSeconds(0, 0);
  finish.setSeconds(0, 0);
  start.setMonth(start.getMonth() - 3);
  finish.setMonth(finish.getMonth() + 6);
  return { start, finish };
};

/** Meet columns to hide and show when the chosen meets change; others keep what the user did to them. */
export const columnToggles = (visible: string[], chosen: string[]): { hide: string[]; show: string[] } => ({
  hide: visible.filter((meet) => !chosen.includes(meet)),
  show: chosen.filter((meet) => !visible.includes(meet)),
});

/** A lookup that only asks the server once enough filters are chosen. */
export const lookupLoader = (endpoint: string, params: () => Record<string, string[]>) => (): Promise<any> => {
  const data = params();
  return Object.values(data).every((chosen) => chosen.length) ? fetchForGrid(endpoint, { data }) : Promise.resolve([]);
};

/** The options Django rendered with `json_script`, outside `#app`. */
export const readOptions = (id: string): FilterOption[] =>
  JSON.parse(document.getElementById(id)?.textContent || '[]');
