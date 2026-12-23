import CustomStore from 'devextreme/data/custom_store';
import { fetchForGrid, lookupLoader } from '../shared/assembly/filters';

export interface Endpoints {
  gatherings: string;
  attendings: string;
  teams: string;
  characters: string;
  categories: string;
}

const lookup = (endpoint: string, displayExpr: string, params: () => Record<string, string[]>) => ({
  valueExpr: 'id',
  displayExpr,
  dataSource: { store: new CustomStore({ key: 'id', load: lookupLoader(endpoint, params) }) },
});

export const attendancesColumns = (
  endpoints: Endpoints,
  meets: () => string[],
  characters: () => string[],
) => [
  { dataField: 'id', allowGrouping: false },
  { dataField: 'gathering', groupIndex: 0, lookup: lookup(endpoints.gatherings, 'gathering_label', () => ({ meets: meets() })) },
  {
    caption: 'Attending (Register)',
    dataField: 'attending',
    lookup: lookup(endpoints.attendings, 'attending_label', () => ({ meets: meets(), characters: characters() })),
  },
  { dataField: 'team', lookup: lookup(endpoints.teams, 'display_name', () => ({ meets: meets() })) },
  { dataField: 'character', lookup: lookup(endpoints.characters, 'display_name', () => ({ meets: meets() })) },
  {
    dataField: 'category',
    lookup: {
      valueExpr: 'id',
      displayExpr: 'display_name',
      dataSource: () => ({
        store: new CustomStore({
          key: 'id',
          load: (loadOptions: Record<string, any>) =>
            fetchForGrid(endpoints.categories, { data: { ...loadOptions, type: 'attendance' } }),
          byKey: (key: unknown) => fetchForGrid(`${endpoints.categories}${key}/`),
        }),
      }),
    },
  },
  { dataField: 'modified', allowGrouping: false, dataType: 'datetime' as const },
];
