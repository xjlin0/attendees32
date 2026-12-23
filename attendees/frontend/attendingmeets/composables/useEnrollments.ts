/**
 * The grid's data: the enrollments store, and the columns with the lookups behind each one. The meet,
 * character, team and attending lists follow what the filters and the edited row say.
 */
import CustomStore from 'devextreme/data/custom_store';
import notify from 'devextreme/ui/notify';
import { accessItemFromSessionStorage, filterDevExtremeArgs } from '../../shared/utilities';
import { assembliesOf, queryDate, setAssemblyValue, setMeetValue } from '../logic';
import { get, withLoadOptions, write } from '../api';
import { OPTIONS_KEY, type Filters } from './useFilters';
import type { Dataset } from '../types';

const SORT_HINT = 'hold the "Shift" key and click to apply sorting, hold the "Ctrl" key and click to cancel sorting.';
const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

const toast = (message: string, type: 'success' | 'info') =>
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, 2000);

const timeout = (milliseconds: number) => ({ signal: AbortSignal.timeout(milliseconds) });

const page = (result: any) => ({
  data: result.data,
  totalCount: result.totalCount,
  summary: result.summary,
  groupCount: result.groupCount,
});

export function useEnrollments(dataset: Dataset, filters: Filters, grades: string[], pageSize: () => number | undefined) {
  const selected = () => ({
    meets: filters.meets.value,
    characters: filters.characters.value,
    start: queryDate(filters.from.value),
    finish: queryDate(filters.till.value),
  });
  const storedMeets = (): string[] => accessItemFromSessionStorage(OPTIONS_KEY, 'selectedMeetSlugs') || [];
  const one = (endpoint: string) => (key: unknown) => get(`${endpoint}${key}/`);

  const enrollments = new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const { meets, characters, start, finish } = selected();
      if (!meets.length) return { data: [], totalCount: 0, groupCount: 0 };
      const args: Record<string, any> = { meets, characters, start, finish };
      const size = pageSize();
      if (size !== undefined) args.take = size;
      withLoadOptions(args, loadOptions, ['groupSummary']);
      try {
        return page(await get(dataset.attendingmeetsEndpoint, args, timeout(60000)));
      } catch (error) {
        console.warn(error);
        return Promise.reject('Data Loading Error for attendingmeet datagrid, probably time out?');
      }
    },
    byKey: async (key: unknown) => (await get(`${dataset.attendingmeetsEndpoint}${key}/`)).data,
    update: async (key: unknown, values: unknown) => {
      await write(`${dataset.attendingmeetsEndpoint}${key}/`, { method: 'PATCH', json: values, headers: JSON_HEADERS });
      toast('update attendingmeet success', 'success');
    },
    insert: async (values: unknown) => {
      const created = await write(dataset.attendingmeetsEndpoint, { method: 'POST', json: values, headers: JSON_HEADERS });
      toast('Create attendingmeet success', 'success');
      return created;
    },
    remove: async (key: unknown) => {
      await write(`${dataset.attendingmeetsEndpoint}${key}/`, { method: 'DELETE' });
      toast('removed attendingmeet success', 'info');
    },
  });

  const attendings = () => ({
    store: new CustomStore({
      key: 'id',
      load: async (loadOptions: any) => {
        const { meets, characters, start, finish } = selected();
        if (!meets.length) return { data: [], totalCount: 0, groupCount: 0 };
        const args = withLoadOptions(
          {
            meets,
            characters,
            searchOperation: loadOptions.searchOperation,
            searchValue: loadOptions.searchValue,
            searchExpr: loadOptions.searchExpr,
            start,
            finish,
          },
          loadOptions,
        );
        try {
          return page(await get(dataset.attendingsEndpoint, args, timeout(10000)));
        } catch (error) {
          console.warn(error);
          return Promise.reject('Data Loading Error for attending lookup, probably time out?');
        }
      },
      byKey: (key: unknown) => (key ? one(dataset.attendingsEndpoint)(key) : Promise.resolve(undefined)),
    }),
  });

  const assemblies = {
    store: new CustomStore({
      key: 'id',
      load: async (loadOptions: any) => {
        const args = filterDevExtremeArgs(loadOptions, {
          take: 9999,
          searchOperation: loadOptions.searchOperation,
          searchValue: loadOptions.searchValue,
          searchExpr: loadOptions.searchExpr,
        });
        try {
          return page(await get(dataset.assembliesEndpoint, args, timeout(5000)));
        } catch (error) {
          console.warn(error);
          return Promise.reject('Data Loading Error for assemblies lookup, probably time out?');
        }
      },
      byKey: (key: unknown) => (key ? one(dataset.assembliesEndpoint)(key) : Promise.resolve(undefined)),
    }),
  };

  // id -> [major character, default weeks], for choosing a meet in the editor.
  const meetData: Parameters<typeof setMeetValue>[0] = {};

  // `options.data` is the row in the editor; without it the list is the column's.
  const meetLookup = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: async (searchOpts: any) => {
        const params = { ...searchOpts, model: 'attendingmeet' };
        if (options?.data) params['assemblies[]'] = options.data.assembly;
        const result = await get(dataset.meetsEndpointBySlug, params);
        (result.data || []).forEach((meet: any) => {
          meetData[meet.id] = [meet.major_character, meet.infos?.['default_attendingmeet_in_weeks']];
        });
        return result.data;
      },
      byKey: one(dataset.meetsEndpointBySlug),
    }),
  });

  const characterLookup = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOpts: any) => {
        const params = { ...searchOpts, take: 9999 };
        if (options?.data?.meet__assembly) {
          params['assemblies[]'] = options.data.meet__assembly;
        } else {
          const ids = assembliesOf(filters.meets.value, filters.rules.value);
          if (ids.length) params.assemblies = ids; // sent as assemblies[]=
        }
        return get(dataset.charactersEndpoint, params);
      },
      byKey: one(dataset.charactersEndpoint),
    }),
  });

  const categoryLookup = () => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOpts: any) => get(dataset.categoriesEndpoint, { ...searchOpts, type: 'attendance', take: 9999 }),
      byKey: one(dataset.categoriesEndpoint),
    }),
  });

  const teamLookup = (options: any) => ({
    store: new CustomStore({
      key: 'id',
      load: (searchOpts: any) => {
        const params = { ...searchOpts, take: 9999 };
        if (options?.data?.meet) {
          params['meets[]'] = options.data.meet;
          delete params.filter;
        } else {
          const meets = filters.meets.value.length ? filters.meets.value : storedMeets();
          if (meets.length) params.meets = meets; // sent as meets[]=
        }
        return get(dataset.teamsEndpoint, params);
      },
      byKey: one(dataset.teamsEndpoint),
    }),
  });

  const lookup = (dataSource: unknown) => ({ valueExpr: 'id', displayExpr: 'display_name', dataSource });
  const column = (dataField: string, options: Record<string, unknown> = {}) => ({
    dataField,
    dataHtmlTitle: SORT_HINT,
    ...options,
  });
  const required = [{ type: 'required' }];
  const dateTime = {
    dataType: 'datetime',
    format: 'MM/dd/yyyy',
    editorOptions: { type: 'datetime', dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss' },
  };

  const columns: any[] = [
    column('attending', {
      sortOrder: 'asc',
      validationRules: required,
      calculateDisplayValue: 'attending__attendee', // a function cannot be sorted on by the server
      cellTemplate: 'attendingCell',
      lookup: { valueExpr: 'id', displayExpr: 'attending_label', dataSource: attendings },
    }),
    column('meet__assembly', {
      groupIndex: 0,
      validationRules: required,
      caption: 'Group (Assembly)',
      setCellValue: setAssemblyValue,
      lookup: lookup(assemblies),
    }),
    column('meet', {
      width: '10%',
      validationRules: required,
      setCellValue: (newData: any, value: number, currentData: any) => setMeetValue(meetData, newData, value, currentData),
      editorOptions: { placeholder: 'Example: "The Rock"' },
      lookup: lookup(meetLookup),
    }),
    column('character', { validationRules: required, lookup: lookup(characterLookup) }),
    column('category', {
      validationRules: required,
      visible: false,
      editorOptions: { showClearButton: true },
      lookup: lookup(categoryLookup),
    }),
    column('team', { visible: false, editorOptions: { showClearButton: true }, lookup: lookup(teamLookup) }),
    column('start', { validationRules: required, ...dateTime }),
    column('attending__registration__registrant__infos__names__original', {
      caption: 'Registrant',
      visible: false,
      allowEditing: false,
      cellTemplate: 'registrantCell',
    }),
    column('attending__attendee__infos__fixed__grade', {
      caption: 'Grade',
      visible: false,
      allowEditing: false,
      cellTemplate: 'gradeCell',
    }),
    column('finish', { validationRules: required, ...dateTime }),
    { dataField: 'infos.note', allowGrouping: false, caption: 'Note', dataType: 'string' },
  ];

  const gradeName = (value: string) => grades[parseInt(value, 10)];

  return { dataSource: { store: enrollments }, columns, gradeName };
}
