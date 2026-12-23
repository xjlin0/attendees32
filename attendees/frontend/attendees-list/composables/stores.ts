/** The data behind the grid: a page of attendees, and the divisions its lookup column names. */
import CustomStore from 'devextreme/data/custom_store';
import { request } from '../../shared/http';
import { filterDevExtremeArgs } from '../../shared/utilities';

export const LOAD_ERROR = 'Data Loading Error, probably time out?';
const LOAD_TIMEOUT = 99999;

export interface AttendeesStoreOptions {
  /** The activities chosen in the selector, read on every load. */
  meetIds: () => number[];
  /** An export wants every row, not the current page. */
  isExporting: () => boolean;
  /** The rows of a load, with the activities that were asked for. */
  onLoaded: (rows: object[], meetIds: number[]) => void;
}

export function createAttendeesStore(endpoint: string, options: AttendeesStoreOptions) {
  return new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const meetIds = options.meetIds();
      const args = filterDevExtremeArgs(loadOptions, { meets: JSON.stringify(meetIds) });
      if (options.isExporting()) args.take = 99999; // https://supportcenter.devexpress.com/ticket/details/t929388

      let result: any;
      try {
        result = await request(endpoint, { data: args, signal: AbortSignal.timeout(LOAD_TIMEOUT) });
      } catch (error) {
        console.log('loading error, here is error: ', error);
        throw LOAD_ERROR; // a string rejection is what the grid prints
      }
      if (!Array.isArray(result?.data)) throw LOAD_ERROR;
      options.onLoaded(result.data, meetIds);
      return {
        data: result.data,
        totalCount: result.totalCount,
        summary: result.summary,
        groupCount: result.groupCount,
      };
    },
    byKey: (key: string) => request(`${endpoint}${key}/`),
  });
}

export const createDivisionsStore = (endpoint: string) =>
  new CustomStore({
    key: 'id',
    load: () => request(endpoint),
    byKey: (key: number) => request(`${endpoint}${key}/`),
  });
