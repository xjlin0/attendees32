/** The data behind the gatherings grid: the gatherings themselves and the popup form's lookups. */
import CustomStore from 'devextreme/data/custom_store';
import { request } from '../../shared/http';
import { addLoadOptions, toQueryDate, toStoreError } from '../../shared/occasionLogic';
import { centeredNotify } from '../../shared/occasionUi';

export interface GatheringEndpoints {
  gatherings: string;
  meetsById: string;
  contentTypeModels: string;
}

export interface GridFilters {
  meets: () => string[];
  from: () => Date | null;
  till: () => Date | null;
}

const orStoreError = <T>(promise: Promise<T>): Promise<T> =>
  promise.catch((error) => {
    throw toStoreError(error);
  });
const get = (url: string, data?: Record<string, any>) => orStoreError(request(url, data ? { data } : {}));
const send = (url: string, method: string, json: unknown, message: string, type: 'success' | 'info' = 'success') =>
  orStoreError(request(url, { method, json })).then((result) => {
    centeredNotify(message, type, 2000);
    return result;
  });

export function createGatheringStores(endpoints: GatheringEndpoints, filters: GridFilters, grid: () => any) {
  /** The list endpoint of the chosen location type, where the Location box searches. */
  let locationEndpoint = '';
  let locationEndpoints: Record<string, string> = {};

  const gatherings = new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const meets = filters.meets();
      if (!meets.length) return { data: [], totalCount: 0, groupCount: 0 };

      const { pageSize, pageIndex } = grid().state();
      const args = addLoadOptions(
        {
          requireTotalCount: true,
          take: pageSize,
          skip: pageSize * pageIndex,
          meets,
          start: toQueryDate(filters.from()),
          finish: toQueryDate(filters.till()),
        },
        loadOptions,
      );
      try {
        const result: any = await request(endpoints.gatherings, {
          data: args,
          signal: AbortSignal.timeout(30000),
        });
        return {
          data: result.data,
          totalCount: result.totalCount,
          summary: result.summary,
          groupCount: result.groupCount,
        };
      } catch {
        throw new Error('Data Loading Error, probably time out?');
      }
    },
    byKey: (key: any) => get(`${endpoints.gatherings}${key}/`).then((result) => result.data),
    update: (key: any, values: any) =>
      send(`${endpoints.gatherings}${key}/`, 'PATCH', values, 'update gathering success'),
    insert: (values: any) => send(endpoints.gatherings, 'POST', values, 'Create gathering success'),
    remove: (key: any) =>
      send(`${endpoints.gatherings}${key}/`, 'DELETE', undefined, 'removed gathering success', 'info'),
  });

  const meets = new CustomStore({
    key: 'id',
    load: (options: any) => {
      const params: Record<string, any> = { model: 'gathering', take: 999 };
      if (options.searchValue) {
        params.searchValue = options.searchValue;
        params.searchExpr = options.searchExpr;
        params.searchOperation = options.searchOperation;
      }
      return get(endpoints.meetsById, params).then((result) => result.data);
    },
    byKey: (key: any) => get(`${endpoints.meetsById}${key}/`),
  });

  const locationTypes = new CustomStore({
    key: 'id',
    load: () =>
      get(endpoints.contentTypeModels, { query: 'location' }).then((result) => {
        locationEndpoints = Object.fromEntries(result.data.map((item: any) => [item.id, item.endpoint]));
        return result.data;
      }),
    byKey: (key: any) =>
      get(`${endpoints.contentTypeModels}${key}/`, { query: 'location' }).then((result) => {
        if (result.data?.[0]?.endpoint) locationEndpoint = result.data[0].endpoint;
        return result.data;
      }),
  });

  const locations = new CustomStore({
    key: 'id',
    load: (args: any) =>
      locationEndpoint ? get(locationEndpoint, args).then((result) => result.data) : (undefined as any),
    byKey: (key: any) =>
      locationEndpoint
        ? get(`${locationEndpoint}${key}/`).then((result) => {
            // Keys of models other than address are integers; keep the type the row has.
            if (result && result.id && parseInt(key, 10) === result.id) result.id = key;
            return result;
          })
        : (undefined as any),
  });

  return {
    gatherings,
    meets,
    locationTypes,
    locations,
    useLocationType: (type: string | number) => {
      locationEndpoint = locationEndpoints[type];
    },
  };
}
