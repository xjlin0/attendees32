<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxForm } from 'devextreme-vue/form';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { DxRequiredRule, DxValidator } from 'devextreme-vue/validator';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { request } from '../shared/http';
import {
  accessItemFromSessionStorage,
  clearGridStatesInSessionStorage,
  datagridStorageKeys,
} from '../shared/utilities';
import AttendancesGrid from './components/AttendancesGrid.vue';
import {
  DEFAULT_CATEGORY_IDS,
  DEFAULT_MEET_HELP,
  assembliesOfMeets,
  collectMeetRules,
  defaultFrom,
  defaultTill,
  isFromValid,
  isTillValid,
  sameSelection,
  scheduleHelpText,
  selectTags,
  statsParams,
  toMinuteISO,
  type MeetRules,
} from './logic';

const props = defineProps<{ dataset: Record<string, string> }>();
const endpoints = props.dataset;

const VALIDATION_GROUP = 'attendanceStatisticsFilters';
const optsKey = datagridStorageKeys.attendanceStatisticsListViewOpts;
// "From" has always been kept with the attendances page's options, and "Till" written there but read from ours.
const datesKey = datagridStorageKeys.attendancesListViewOpts;
const stored = (itemKey: string) => accessItemFromSessionStorage(optsKey, itemKey);
const store = (itemKey: string, value: any) => accessItemFromSessionStorage(optsKey, itemKey, value);

// Remove the saved search text without interfering with column visibility.
clearGridStatesInSessionStorage(datagridStorageKeys.attendanceStatisticsListView);

const filterMeetsByDate = ref(true);
const gatheringCount = ref(0);
const meetHelpText = ref(DEFAULT_MEET_HELP);

const storedFrom = accessItemFromSessionStorage(datesKey, 'filterFromString');
const storedTill = stored('filterTillString');
let filterFrom: Date | null = storedFrom ? new Date(storedFrom) : defaultFrom();
let filterTill: Date | null = storedTill ? new Date(storedTill) : defaultTill();

const meets = shallowRef<string[]>([]);
let characters: string[] = [];
let categories: number[] = [...DEFAULT_CATEGORY_IDS];
let teams: string[] = [];
let meetRules: MeetRules = {};

const formRef = ref<InstanceType<typeof DxForm> | null>(null);
let meetsBox: any = null;
let grid: any = null;
const form = () => (formRef.value as any)?.instance;
const editor = (dataField: string) => form()?.getEditor(dataField);
const validate = () => form()?.validate();

function updateGatheringCountAndDatagrid() {
  // Without both dates there is no count to ask for, and the grid stays as it is.
  if (!meets.value.length || !filterFrom || !filterTill) return;
  request(endpoints.gatheringsEndpoint, {
    data: { take: 9999, meets: meets.value, start: filterFrom.toISOString(), finish: filterTill.toISOString() },
  }).then(
    (result) => {
      gatheringCount.value = result.totalCount;
      grid?.refresh();
    },
    () => {},
  );
}

const meetsDataSource = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const params: Record<string, any> = { take: 999, grouping: 'assembly_name', model: 'attendance' };
      if (filterMeetsByDate.value) {
        params.start = toMinuteISO(filterFrom);
        params.finish = toMinuteISO(filterTill);
      }
      const result = await request(endpoints.meetsEndpointBySlug, { data: params });
      if (!Object.keys(meetRules).length && result.data?.[0]) meetRules = collectMeetRules(result.data);
      // Restore the saved choice once the tag box has the items this load returns.
      setTimeout(() => selectTags(meetsBox, stored('selectedMeetSlugs') || []));
      return result.data;
    },
  }),
});

const categoriesDataSource = new DataSource({
  store: new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const result = await request(endpoints.categoriesEndpoint, {
        data: { ...loadOptions, type: 'attendance', take: 9999 },
      });
      return result.data;
    },
  }),
});

const charactersDataSource = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const params: Record<string, any> = { take: 9999, grouping: 'assembly_name' };
      const meetSlugs = meets.value.length ? meets.value : stored('selectedMeetSlugs');
      const assemblies = assembliesOfMeets(meetRules, meetSlugs);
      if (assemblies.length) params.assemblies = assemblies;
      const result = await request(endpoints.charactersEndpoint, { data: params });
      setTimeout(() => selectTags(editor('characters'), stored('selectedCharacterSlugs') || []));
      return result.data;
    },
  }),
});

const teamsDataSource = new DataSource({
  store: new CustomStore({
    key: 'id',
    load: (loadOptions: any) => {
      const params: Record<string, any> = { ...loadOptions, take: 9999 };
      const meetSlugs = meets.value.length ? meets.value : stored('selectedMeetSlugs');
      if (meetSlugs?.length) params.meets = meetSlugs;
      return request(endpoints.teamsEndpoint, { data: params });
    },
  }),
});

async function loadStats(loadOptions: any) {
  const params = statsParams(
    { meets: meets.value, characters, categories, teams, from: filterFrom, till: filterTill },
    loadOptions,
  );
  if (!params) return { data: [], totalCount: 0, groupCount: 0 };
  try {
    const result = await request(endpoints.attendanceStatsEndpoint, { data: params, signal: AbortSignal.timeout(60000) });
    return { data: result.data, totalCount: result.totalCount, summary: result.summary, groupCount: result.groupCount };
  } catch {
    throw new Error('Data Loading Error for attendance stats datagrid, probably time out?');
  }
}

function onDateChanged(storageItem: string, value: Date | null) {
  accessItemFromSessionStorage(datesKey, storageItem, value ? value.toJSON() : null);
  // Screen for active meets by their start and finish.
  if (filterMeetsByDate.value) meetsDataSource.reload();
  if (meets.value.length && characters.length) updateGatheringCountAndDatagrid();
}

function onMeetsChanged(e: any) {
  meets.value = e.value || [];
  store('selectedMeetSlugs', e.value);
  validate();
  meetHelpText.value = DEFAULT_MEET_HELP;
  if (!meets.value.length) return;
  editor('characters')?.option('value', []);
  charactersDataSource.reload();
  if (categories.length) updateGatheringCountAndDatagrid();
  if (meets.value.length < 2) {
    const meet = meetRules[meets.value[0]];
    if (meet) meetHelpText.value = scheduleHelpText(meet, navigator.language);
  }
}

function onFilterMeetsByDateChanged() {
  meetsDataSource.reload();
}

function resetSettings() {
  if (!window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets/Character/Time) in this page?')) return;
  grid.state(null);
  window.sessionStorage.removeItem(optsKey);
  selectTags(editor('characters'), []);
  selectTags(editor('categories'), [...DEFAULT_CATEGORY_IDS]);
  selectTags(editor('teams'), []);
  selectTags(meetsBox, []);
  editor('filter-from').option('value', defaultFrom());
  editor('filter-till').option('value', defaultTill());
}

const selectAllButton = (title: string, onClick: () => void) => ({
  name: 'selectAll',
  stylingMode: 'outlined' as const,
  location: 'after' as const,
  options: { icon: 'fas fa-solid fa-check-double', type: 'default', elementAttr: { title }, onClick },
});

const meetsButtons = ['clear' as const, selectAllButton('select all meets', () => selectTags(meetsBox))];
const onMeetsInitialized = (e: any) => (meetsBox = e.component);

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
// DxForm rebuilds its editors from `editorOptions` when it lays out again, as on crossing a screen-size
// breakpoint. These keep the current value there, so an editor never shows one value while we query another.
const fromOptions: Record<string, any> = {
  showClearButton: true,
  value: filterFrom,
  type: 'datetime',
  onValueChanged: (e: any) => {
    filterFrom = fromOptions.value = e.value;
    onDateChanged('filterFromString', e.value);
  },
};
const tillOptions: Record<string, any> = {
  showClearButton: true,
  type: 'datetime',
  value: filterTill,
  onValueChanged: (e: any) => {
    filterTill = tillOptions.value = e.value;
    onDateChanged('filterTillString', e.value);
  },
};
const categoriesOptions: Record<string, any> = {
  valueExpr: 'id',
  displayExpr: 'display_name',
  value: [...DEFAULT_CATEGORY_IDS],
  dataSource: categoriesDataSource,
  onValueChanged: (e: any) => {
    categoriesOptions.value = e.value;
    categories = e.value || [];
    store('selectedCategoryIds', e.value);
    validate();
    if (meets.value.length && categories.length && grid) updateGatheringCountAndDatagrid();
  },
};

const dateRule = (validationCallback: (e: any) => boolean) => ({
  reevaluate: true,
  type: 'custom' as const,
  message: 'filter date "Till" is earlier than "From"',
  validationCallback,
});

// Built once: DxForm renders again whenever these change.
const items = [
  {
    colSpan: 3,
    cssClass: 'filter-from',
    dataField: 'filter-from',
    helpText: `Gathering from mm/dd/yyyy in ${timeZone} time`,
    validationRules: [dateRule((e) => isFromValid(e.value, filterTill))],
    label: { location: 'top' as const, text: 'From (mm/dd/yyyy)' },
    editorType: 'dxDateBox' as const,
    editorOptions: fromOptions,
  },
  {
    colSpan: 3,
    cssClass: 'filter-till',
    dataField: 'filter-till',
    helpText: `Gathering till mm/dd/yyyy in ${timeZone} time`,
    validationRules: [dateRule((e) => isTillValid(e.value, filterFrom))],
    label: { location: 'top' as const, text: 'Till(excluded)' },
    editorType: 'dxDateBox' as const,
    editorOptions: tillOptions,
  },
  {
    dataField: 'meets',
    colSpan: 4,
    cssClass: 'selected-meets',
    isRequired: true,
    label: { location: 'top' as const, text: 'Select activities(meets)' },
    template: 'meetsField',
  },
  {
    colSpan: 2,
    dataField: 'categories',
    cssClass: 'selected-categories',
    editorType: 'dxTagBox' as const,
    validationRules: [{ type: 'required' as const, message: 'Required' }],
    helpText: '(to be counted)',
    label: { location: 'top' as const, text: 'category' },
    editorOptions: categoriesOptions,
  },
  {
    dataField: 'characters',
    colSpan: 8,
    cssClass: 'selected-characters',
    label: { location: 'top' as const, text: 'Select characters' },
    editorType: 'dxTagBox' as const,
    editorOptions: {
      valueExpr: 'slug',
      displayExpr: 'display_name',
      showClearButton: true,
      searchEnabled: false,
      buttons: ['clear', selectAllButton('select all characters', () => selectTags(editor('characters')))],
      grouped: true,
      dataSource: charactersDataSource,
      onValueChanged: (e: any) => {
        characters = e.value || [];
        store('selectedCharacterSlugs', e.value);
        validate();
        if (!sameSelection(e.value, e.previousValue) && meets.value.length && categories.length && grid) {
          updateGatheringCountAndDatagrid();
        }
      },
    },
  },
  {
    colSpan: 4,
    dataField: 'teams',
    cssClass: 'selected-teams',
    editorType: 'dxTagBox' as const,
    label: { location: 'top' as const, text: 'Select teams' },
    editorOptions: {
      valueExpr: 'id',
      displayExpr: 'display_name',
      showClearButton: true,
      dataSource: teamsDataSource,
      onValueChanged: (e: any) => {
        teams = e.value || [];
        store('selectedTeamIds', e.value);
        validate();
        if (meets.value.length && categories.length && grid) updateGatheringCountAndDatagrid();
      },
    },
  },
  {
    colSpan: 12,
    dataField: 'filtered_attendance_set',
    label: { location: 'top' as const, text: ' ', showColon: false }, // a space is needed to remove the label
    template: 'attendances',
  },
];
</script>

<template>
  <div class="d-flex justify-content-between">
    <div class="d-flex">
      <h3>Attendance Statistics</h3>
    </div>
    <div>
      <DxCheckBox
        id="custom-control-filter-meets-checkbox"
        v-model:value="filterMeetsByDate"
        hint="When checked, the dropdown list of Meets will be filtered based on the From/Till date&amp;time"
        text="Filter meets by date/time"
        @value-changed="onFilterMeetsByDateChanged"
      />
    </div>
    <div>
      Totally <span id="gathering-count">{{ gatheringCount }}</span> gatherings by the chosen conditions.
    </div>
  </div>

  <form class="filters-dxform" @submit.prevent>
    <DxForm ref="formRef" :col-count="12" :items="items" :validation-group="VALIDATION_GROUP">
      <template #meetsField="{ data }">
        <div>
          <!-- The tag box must not be the first child: on laying out again DxForm would replace its
               "Required" rule with one saying "... is required". -->
          <div>
            <DxTagBox
              :input-attr="data.editorOptions.inputAttr"
              :value="meets"
              :data-source="meetsDataSource"
              value-expr="slug"
              display-expr="display_name"
              :show-clear-button="true"
              :search-enabled="false"
              :grouped="true"
              :buttons="meetsButtons"
              @initialized="onMeetsInitialized"
              @value-changed="onMeetsChanged"
            >
              <DxValidator :validation-group="VALIDATION_GROUP">
                <DxRequiredRule message="Required" />
              </DxValidator>
            </DxTagBox>
          </div>
          <div class="dx-field-item-help-text">{{ meetHelpText }}</div>
        </div>
      </template>
      <template #attendances>
        <div>
          <AttendancesGrid :load="loadStats" @ready="(instance: any) => (grid = instance)" @reset="resetSettings" />
        </div>
      </template>
    </DxForm>
  </form>
</template>
