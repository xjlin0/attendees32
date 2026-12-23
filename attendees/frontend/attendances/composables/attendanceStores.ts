/** The data behind the attendances grid: the attendances themselves and the column lookups. */
import CustomStore from 'devextreme/data/custom_store';
import { request } from '../../shared/http';
import { addLoadOptions, setList, toQueryDate, toStoreError, type Meet } from '../../shared/occasionLogic';
import { centeredNotify } from '../../shared/occasionUi';

export interface AttendanceEndpoints {
  attendances: string;
  attendings: string;
  gatherings: string;
  characters: string;
  assemblies: string;
  meetsById: string;
  categories: string;
  teams: string;
}

export interface AttendanceFilters {
  meets: () => string[];
  characters: () => string[];
  from: () => Date | null;
  till: () => Date | null;
  /** The chosen meets, or the remembered ones while none is chosen. */
  rememberedMeets: () => string[] | undefined;
  meetBySlug: (slug: string) => Meet | undefined;
}

const get = (url: string, data?: Record<string, any>) =>
  request(url, data ? { data } : {}).catch((error) => {
    throw toStoreError(error);
  });
const send = (url: string, method: string, json: unknown, message: string, type: 'success' | 'info' = 'success') =>
  request(url, { method, json }).then(
    (result) => {
      centeredNotify(message, type, 2000);
      return result;
    },
    (error) => {
      throw toStoreError(error);
    },
  );

/** A lookup store whose items are fetched one by one as `<url><key>/`. */
const byKeyFrom = (url: string) => (key: any) => get(`${url}${key}/`);

export function createAttendanceStores(endpoints: AttendanceEndpoints, filters: AttendanceFilters, grid: () => any) {
  /** Meet of each gathering offered so far, to pick its default character. */
  const gatheringMeet = new Map<number, number>();

  const assembliesOf = (meets: string[] | undefined): number[] => [
    ...new Set((meets || []).flatMap((slug) => filters.meetBySlug(slug)?.assembly ?? [])),
  ];

  const window_ = () => ({ start: toQueryDate(filters.from()), finish: toQueryDate(filters.till()) });

  const attendances = new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const meets = filters.meets();
      const characters = filters.characters();
      if (!meets.length || !characters.length) return { data: [], totalCount: 0, groupCount: 0 };

      const args: Record<string, any> = { meets, characters, ...window_() };
      if (grid()) args.take = grid().pageSize();
      addLoadOptions(args, loadOptions);
      try {
        const result: any = await request(endpoints.attendances, { data: args, signal: AbortSignal.timeout(60000) });
        return {
          data: result.data,
          totalCount: result.totalCount,
          summary: result.summary,
          groupCount: result.groupCount,
        };
      } catch {
        throw new Error('Data Loading Error for attendances datagrid, probably time out?');
      }
    },
    byKey: (key: any) => get(`${endpoints.attendances}${key}/`).then((result) => result.data),
    update: (key: any, values: any) =>
      send(`${endpoints.attendances}${key}/`, 'PATCH', values, 'update attendance success'),
    insert: (values: any) => send(endpoints.attendances, 'POST', values, 'Create attendance success'),
    remove: (key: any) =>
      send(`${endpoints.attendances}${key}/`, 'DELETE', undefined, 'removed attendance success', 'info'),
  });

  const attendings = new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const args = addLoadOptions(
        {
          meets: filters.meets(),
          characters: filters.characters(),
          searchOperation: loadOptions.searchOperation,
          searchValue: loadOptions.searchValue,
          searchExpr: loadOptions.searchExpr,
          ...window_(),
        },
        // the lookup is sorted the way the grid is grouped
        { ...loadOptions, sort: grid()?.getDataSource().loadOptions().group },
        ['skip', 'take', 'requireTotalCount', 'requireGroupCount', 'sort', 'filter', 'totalSummary'],
      );
      try {
        const result: any = await request(endpoints.attendings, { data: args, signal: AbortSignal.timeout(10000) });
        return {
          data: result.data,
          totalCount: result.totalCount,
          summary: result.summary,
          groupCount: result.groupCount,
        };
      } catch {
        throw new Error('Data Loading Error for attending lookup, probably time out?');
      }
    },
    byKey: (key: any) => (key ? get(`${endpoints.attendings}${key}/`) : (undefined as any)),
  });

  const assemblies = new CustomStore({
    key: 'id',
    load: () => get(endpoints.assemblies),
    byKey: (key: any) => (key ? byKeyFrom(endpoints.assemblies)(key) : (undefined as any)),
  });

  const meets = new CustomStore({
    key: 'id',
    load: () => get(endpoints.meetsById, { take: 9999 }),
    byKey: (key: any) => (key ? byKeyFrom(endpoints.meetsById)(key) : (undefined as any)),
  });

  // The stores below depend on the row being edited, so the grid asks for one per row.

  const characters = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOptions: any) => {
        const params: Record<string, any> = { ...searchOptions, take: 9999 };
        if (options.data?.gathering__meet__assembly) {
          setList(params, 'assemblies', options.data.gathering__meet__assembly);
        } else {
          const found = assembliesOf(filters.meets());
          if (found.length) setList(params, 'assemblies', found);
        }
        return get(endpoints.characters, params);
      },
      byKey: byKeyFrom(endpoints.characters),
    }),
  });

  const gatherings = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOptions: any) => {
        const params: Record<string, any> = { ...searchOptions };
        setList(params, 'meets', options.data?.meet ? options.data.meet : filters.meets());
        return get(endpoints.gatherings, params).then((result: any) => {
          result?.data?.forEach((gathering: any) => gatheringMeet.set(gathering.id, gathering.meet));
          return result;
        });
      },
      byKey: byKeyFrom(endpoints.gatherings),
    }),
  });

  const categories = () => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOptions: any) => get(endpoints.categories, { ...searchOptions, type: 'attendance', take: 9999 }),
      byKey: byKeyFrom(endpoints.categories),
    }),
  });

  const teams = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOptions: any) => {
        const params: Record<string, any> = { ...searchOptions, take: 9999 };
        if (options.data?.gathering) {
          params.gathering = options.data.gathering; // the popup offers the teams of the chosen meet
        } else {
          const chosen = filters.rememberedMeets();
          if (chosen?.length) setList(params, 'meets', chosen);
        }
        return get(endpoints.teams, params);
      },
      byKey: byKeyFrom(endpoints.teams),
    }),
  });

  return {
    attendances,
    attendings,
    assemblies,
    meets,
    characters,
    gatherings,
    categories,
    teams,
    gatheringMeet,
  };
}
