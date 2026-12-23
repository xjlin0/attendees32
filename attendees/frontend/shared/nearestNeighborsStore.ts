/**
 * Data side of NearestNeighbors.vue: the DevExtreme store behind its grid, and the map link.
 * Pages use the component, not this file.
 */
import CustomStore from 'devextreme/data/custom_store';
import { request } from './http';

export const NEIGHBORS_ERROR = 'Nearest Neighbors Data Loading Error';
export const NEIGHBORS_TIMEOUT = 10000;

export const neighborsUrl = (placeId: string): string => `/whereabouts/api/nearest_neighbors_for/${placeId}/`;

export const mapUrl = (addressRaw: string): string =>
  `https://www.google.com/maps/place/${addressRaw.replaceAll(' ', '+')}`;

/** Query of one page of neighbors. `meets` goes out as `meets[]=slug&meets[]=slug`. */
export function neighborsArgs(loadOptions: { skip?: number; take?: number }, meets?: string[] | null) {
  const args: Record<string, any> = {};
  if (loadOptions.skip) args.skip = loadOptions.skip;
  args.take = loadOptions.take || 20;
  if (meets && meets.length > 0) args.meets = [...meets];
  return args;
}

/**
 * @param targetAttendeeId sent as X-Target-Attendee-Id: the endpoint refuses a request without it.
 * @param selectedMeets read on every load, so a `refresh()` of the grid applies the filter.
 */
export function createNeighborsStore(
  placeId: string,
  targetAttendeeId: string,
  selectedMeets: () => string[] | null | undefined,
) {
  return new CustomStore({
    key: 'place.id',
    load: async (loadOptions: any) => {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), NEIGHBORS_TIMEOUT);
      let result: any;
      try {
        result = await request(neighborsUrl(placeId), {
          data: neighborsArgs(loadOptions, selectedMeets()),
          headers: { 'X-Target-Attendee-Id': targetAttendeeId },
          signal: abort.signal,
        });
      } catch (error: any) {
        // A string rejection is what the grid prints in its error row.
        throw error?.body?.detail || NEIGHBORS_ERROR;
      } finally {
        clearTimeout(timer);
      }
      // A refused guard answers 200 with a sentence, not JSON.
      if (!Array.isArray(result?.data)) throw NEIGHBORS_ERROR;
      return { data: result.data, totalCount: result.totalCount };
    },
  });
}
