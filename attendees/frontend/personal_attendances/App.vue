<template>
  <div class="attendance-container">
    <div class="d-flex justify-content-between">
      <div class="d-flex">
        <h3>Attendances of {{ dataset.attendeeName }}</h3>
      </div>
      <div>
        <DxCheckBox
          id="custom-control-filter-meets-checkbox"
          :value="true"
          hint="When checked, the dropdown list of Meets will be filtered based on the From/Till date&time"
          text="Filter meets by date/time"
          :on-value-changed="filterByDateChanged"
        />
      </div>
      <template v-if="canWrite">
        <DxSwitch
          id="custom-control-edit-switch"
          :value="editingEnabled"
          switched-off-text="Editing disabled"
          switched-on-text="Editing enabled"
          hint="Toggle Editing mode"
          width="18%"
          height="110%"
          :on-value-changed="toggleEditing"
        />
        <div class="d-flex">
          <DxButton
            id="generate-attendances"
            :disabled="generateDisabled"
            text="Generate Attendances & Gatherings"
            height="1.5rem"
            hint="Generate gatherings from existing event schedule and attendances based on attendingmeet. Disabled when multiple meets selected, &quot;Till&quot; empty or not all characters selected."
            :on-click="generate"
          />
        </div>
      </template>
      <div v-else id="user-cannot-write">Editing forbidden</div>
    </div>

    <form ref="filtersElement" class="filters-dxform" @submit.prevent>
      <DxForm ref="filtersForm" :col-count="12" :items="filterItems" />
    </form>

    <DxDataGrid
      id="attendances-datagrid-container"
      ref="gridComponent"
      :data-source="attendances"
      :columns="columns"
      :export="exportOptions"
      :selection="selection"
      :search-panel="searchPanel"
      :allow-column-reordering="true"
      :column-auto-width="true"
      :allow-column-resizing="true"
      column-resizing-mode="nextColumn"
      :hover-state-enabled="true"
      :row-alternation-enabled="true"
      :remote-operations="remoteOperations"
      :paging="paging"
      :pager="pager"
      :state-storing="stateStoring"
      :sorting="sorting"
      :load-panel="loadPanel"
      :word-wrap-enabled="false"
      width="100%"
      :grouping="grouping"
      :group-panel="groupPanel"
      :column-chooser="columnChooser"
      :on-toolbar-preparing="addToolbarButtons"
      :on-cell-click="openDetails"
      :on-init-new-row="startNewRow"
      :on-editing-start="startEditing"
      :on-cell-prepared="titleHeader"
      :on-exporting="exportGrid"
      :on-initialized="onGridInitialized"
    >
      <DxEditing
        mode="popup"
        :allow-updating="editingEnabled"
        :allow-adding="editingEnabled"
        :allow-deleting="editingEnabled"
        :texts="editingTexts"
        :popup="editingPopup"
        :form="editingForm"
      />
      <template #attendingCell="{ data }">
        <div>
          <a title="Click to open a new page of the attendee info" target="_blank" :href="`/persons/attendee/${data.data.attendee_id}`">(Info)</a>
          {{ ' ' }}
          <u title="click to see the attendance details" role="button">{{ data.displayValue }}</u>
          <template v-if="String(data.data.attending__attendee__infos__names__original || '').includes(' by ')">
            {{ ' ' }}
            <a title="Click to open a new page of the registrant info" target="_blank" :href="`/persons/attendee/${data.data.registrant_attendee_id}`">(Info)</a>
          </template>
        </div>
      </template>
      <template #signatureCell="{ data }">
        <img v-if="data.value" :src="data.value" />
      </template>
    </DxDataGrid>
  </div>
</template>

<script setup lang="ts">
import { exportSelectionAsHeld } from '../shared/occasionUi';
/** One person's schedule: their attendances across meets, editable by those allowed to. */
import { onMounted, ref } from 'vue';
import { DxButton } from 'devextreme-vue/button';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxDataGrid, DxEditing } from 'devextreme-vue/data-grid';
import { DxForm } from 'devextreme-vue/form';
import { DxSwitch } from 'devextreme-vue/switch';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { exportGrid } from './exportGrid';
import { allMeetSlugs, batchMessage, generateParams, popupTitle, readyToGenerate } from './logic';
import { api, attendanceStore, centeredNotify, lookupStore } from '../shared/attendanceApi';
import {
  dateOrderRule,
  describeSchedules,
  filterIso,
  setHelpText,
  tillAfterFrom,
  type MeetSchedule,
} from '../shared/attendanceSchedule';
import { HttpError, request } from '../shared/http';
import {
  accessItemFromSessionStorage,
  clearGridStatesInSessionStorage,
  datagridStorageKeys,
  filterDevExtremeArgs,
  setEditingEnabled,
} from '../shared/utilities';

const props = defineProps<{ dataset: Record<string, string> }>();
const endpoints = props.dataset;
const canWrite = endpoints.userCanWrite === 'true';

// Forget the saved search text without disturbing the column arrangement.
clearGridStatesInSessionStorage(datagridStorageKeys.personalAttendancesListView);

const stored = (key: string, value?: unknown) =>
  accessItemFromSessionStorage(datagridStorageKeys.personalAttendancesListViewOpts, key, value);

const filtersElement = ref<HTMLFormElement | null>(null);
const filtersForm = ref<InstanceType<typeof DxForm> | null>(null);
const gridComponent = ref<InstanceType<typeof DxDataGrid> | null>(null);
const form = () => (filtersForm.value as any)?.instance;
const editor = (name: string) => form()?.getEditor(name);
const grid = () => (gridComponent.value as any)?.instance;

const editingEnabled = ref(false);
const generateDisabled = ref(true);
setEditingEnabled(false);

const defaultFrom = () => new Date(new Date().setHours(new Date().getHours() - 1));
const defaultTill = () => new Date(new Date().setMonth(new Date().getMonth() + 1));

/** What the filter editors hold. Not reactive: only requests read it. */
const filters = {
  from: (stored('filterFromString') ? new Date(stored('filterFromString')) : defaultFrom()) as Date | null,
  till: (stored('filterTillString') ? new Date(stored('filterTillString')) : defaultTill()) as Date | null,
  meets: [] as string[],
};
let filterByDate = true;
let selectedMeetRules = 0;

const meetSchedules: Record<string, MeetSchedule> = {};
/** meet id -> [finish, major character], and gathering id -> meet id, to default the character of a new row. */
const meetData: Record<number, [string, number]> = {};
const gatheringMeet: Record<number, number> = {};

// ---------------------------------------------------------------- filter form

const DEFAULT_MEET_HELP =
  "Can't show schedules when multiple selected. Select single one to view its schedules. Please notice that certain ones have NO attendances purposely";

const meets = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const data: Record<string, any> = { take: 999, grouping: 'assembly_name', model: 'attendance' };
      if (filterByDate) {
        data.start = filterIso(filters.from);
        data.finish = filterIso(filters.till);
      }
      const result = await api(endpoints.meetsEndpointBySlug, { data });
      if (Object.keys(meetSchedules).length < 1 && result.data?.[0]) {
        for (const assembly of result.data) {
          for (const meet of assembly.items) {
            meetSchedules[meet.slug] = {
              meetStart: meet.start,
              meetFinish: meet.finish,
              rules: meet.schedule_rules,
              assembly: meet.assembly,
            };
            meetData[meet.id] = [meet.finish, meet.major_character];
          }
        }
      }
      // Once the list is in the selector, put back the meets chosen last time.
      const selected = stored('selectedMeetSlugs') || [];
      setTimeout(() => editor('meets')?.option('value', selected));
      return result.data;
    },
  }),
});

function datesChanged(side: 'from' | 'till', value: Date | null) {
  filters[side] = value;
  if (side === 'till') {
    generateDisabled.value = !isReadyToGenerate();
  }
  stored(side === 'from' ? 'filterFromString' : 'filterTillString', value ? value.toJSON() : null);
  if (filterByDate) meets.reload(); // offer only the meets active in the range
  if (filters.meets.length) grid().refresh();
}

function meetsChanged(value: string[]) {
  filters.meets = value || [];
  stored('selectedMeetSlugs', value);
  form().validate();
  setHelpText(filtersElement.value, 'selected-meets', DEFAULT_MEET_HELP);
  selectedMeetRules = 0;
  generateDisabled.value = true;
  if (!value?.length) return;

  grid().refresh();
  const schedule = value.length < 2 ? meetSchedules[value[0]] : undefined;
  if (!schedule) return;
  const { text, ruleCount, lastDuration } = describeSchedules(schedule);
  selectedMeetRules = ruleCount;
  if (ruleCount && editingEnabled.value && lastDuration > 0) generateDisabled.value = false;
  setHelpText(filtersElement.value, 'selected-meets', text);
}

function isReadyToGenerate(): boolean {
  return readyToGenerate({
    ruleCount: selectedMeetRules,
    editing: editingEnabled.value,
    from: editor('filter-from')?.option('value'),
    till: editor('filter-till')?.option('value'),
    meets: editor('meets')?.option('value'),
    formValid: () => form().validate().isValid,
  });
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const dateItem = (side: 'from' | 'till', label: string, inOrder: (value: Date | null) => boolean) => ({
  colSpan: 3,
  cssClass: `filter-${side}`,
  dataField: `filter-${side}`,
  helpText: `mm/dd/yyyy in ${timeZone} time`,
  validationRules: [dateOrderRule(inOrder)],
  label: { location: 'top' as const, text: label },
  editorType: 'dxDateBox' as const,
  editorOptions: {
    showClearButton: true,
    type: 'datetime',
    value: filters[side],
    onValueChanged: (e: any) => datesChanged(side, e.value),
  },
});

const filterItems = [
  dateItem('from', 'From (mm/dd/yyyy)', (value) => tillAfterFrom(value, filters.till)),
  dateItem('till', 'Till(exclude)', (value) => tillAfterFrom(filters.from, value)),
  {
    dataField: 'meets',
    colSpan: 6,
    helpText: DEFAULT_MEET_HELP,
    cssClass: 'selected-meets',
    validationRules: [{ type: 'required' as const }],
    label: { location: 'top' as const, text: 'Select activities(meets)' },
    editorType: 'dxTagBox' as const,
    editorOptions: {
      valueExpr: 'slug',
      displayExpr: 'display_name',
      showClearButton: true,
      searchEnabled: false,
      grouped: true,
      dataSource: meets,
      buttons: [
        'clear',
        {
          name: 'selectAll',
          stylingMode: 'outlined',
          location: 'after' as const,
          options: {
            icon: 'fas fa-solid fa-check-double',
            type: 'default',
            elementAttr: { title: 'select all meets' },
            onClick: () => editor('meets').option('value', allMeetSlugs(editor('meets').option('items'))),
          },
        },
      ],
      onValueChanged: (e: any) => meetsChanged(e.value),
    },
  },
];

function filterByDateChanged(e: any) {
  filterByDate = e.value;
  meets.reload();
}

// ---------------------------------------------------------------- editing and generating

function toggleEditing(e: any) {
  editingEnabled.value = e.value;
  setEditingEnabled(e.value);
  generateDisabled.value = e.value ? !isReadyToGenerate() : true;
}

async function generate() {
  const till: Date | null = editor('filter-till').option('value');
  if (
    !till ||
    !window.confirm(
      'Are you sure to auto generate all attendances of the chosen meet before the filtered date from character defined in the enrollment?',
    )
  ) {
    return;
  }
  const params = generateParams(endpoints.attendeeId, editor('filter-from').option('value'), till);
  if (!(params.end && form().validate().isValid && filters.meets.length === 1)) {
    centeredNotify("Can't generate, Please select one single meet with duration, and Filter 'till' earlier than filter 'from'", 'error');
    return;
  }
  try {
    const result = await request(endpoints.seriesAttendancesEndpoint, {
      method: 'POST',
      json: { ...params, meet_slug: filters.meets[0] },
    });
    centeredNotify(batchMessage(result), 'success', 3000);
  } catch (error) {
    console.log('series attendances failed:', error);
    const body = error instanceof HttpError ? error.body : String(error);
    centeredNotify(typeof body === 'string' ? body : JSON.stringify(body), 'error', 5000);
  } finally {
    grid().refresh(); // some attendances may have been generated even on errors
  }
}

// ---------------------------------------------------------------- attendances

async function loadAttendances(loadOptions: any) {
  if (!filters.meets.length) return { data: [], totalCount: 0, groupCount: 0 };

  const args: Record<string, any> = {
    attendee: endpoints.attendeeId,
    meets: filters.meets,
    start: filterIso(filters.from),
    finish: filterIso(filters.till),
  };
  if (grid()) args.take = grid().pageSize();
  let result: any;
  try {
    result = await api(endpoints.attendancesEndpoint, { data: filterDevExtremeArgs(loadOptions, args), timeout: 60000 });
  } catch {
    throw new Error('Data Loading Error for attendances datagrid, probably time out?');
  }
  return { data: result.data, totalCount: result.totalCount, summary: result.summary, groupCount: result.groupCount };
}

const attendances = {
  store: attendanceStore({
    endpoint: endpoints.attendancesEndpoint,
    load: loadAttendances,
    removeUrl: (key) => `${endpoints.attendancesEndpoint}${key}/`,
  }),
};

// ---------------------------------------------------------------- grid

const onGridInitialized = (e: any) => exportSelectionAsHeld(e.component);
const exportOptions = { enabled: true, allowExportSelectedData: true };
const selection = { mode: 'multiple' as const, showCheckBoxesMode: 'onLongTap' as const };
const searchPanel = { visible: true, width: 150, placeholder: 'search name or activities ...' };
const remoteOperations = { groupPaging: true };
const paging = { pageSize: 20 };
const pager = {
  visible: true,
  allowedPageSizes: [20, 100, 9999],
  showPageSizeSelector: true,
  showInfo: true,
  showNavigationButtons: true,
};
const stateStoring = {
  enabled: true,
  type: 'sessionStorage' as const,
  storageKey: datagridStorageKeys.personalAttendancesListView,
};
const sorting = { mode: 'multiple' as const };
const loadPanel = { message: 'Fetching...', enabled: true };
const grouping = { autoExpandAll: true };
const groupPanel = { visible: true };
const columnChooser = { enabled: true, mode: 'select' as const };

const editingTexts = {
  confirmDeleteMessage:
    'Are you sure to delete it and all its future attendances? Instead, setting the "finish" date is usually enough!',
};
const editingPopup = {
  showTitle: true,
  title: 'attendanceEditingArgs',
  // The first toolbar button is "Save"; readers only get "Cancel".
  onContentReady: (e: any) => e.component.option('toolbarItems[0].visible', editingEnabled.value),
};
const editingForm = {
  colCount: 2,
  items: [
    { dataField: 'gathering', helpText: "What's the activity?" },
    { dataField: 'attending', helpText: 'who?' },
    { dataField: 'character', helpText: 'define participation role' },
    { dataField: 'team', helpText: '(Optional) joining team' },
    { dataField: 'category', helpText: 'What type of participation?' },
    { dataField: 'start', helpText: '(Optional)participation start time in browser timezone' },
    { dataField: 'finish', helpText: '(Optional)participation end time in browser timezone' },
    {
      dataField: 'infos.note',
      helpText: '(Optional)special memo',
      editorType: 'dxTextArea' as const,
      editorOptions: { autoResizeEnabled: true },
    },
  ],
};

function addToolbarButtons(e: any) {
  e.toolbarOptions.items.unshift({
    location: 'after',
    widget: 'dxButton',
    options: {
      hint: 'Reset Sort/Group/Columns/Meets/Time settings',
      icon: 'clearsquare',
      onClick: () => {
        if (window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets/Time) in this page?')) {
          grid().state(null);
          window.sessionStorage.removeItem(datagridStorageKeys.personalAttendancesListViewOpts);
          editor('meets').option('value', []);
          editor('filter-from').option('value', defaultFrom());
          editor('filter-till').option('value', defaultTill());
        }
      },
    },
  });
}

function openDetails(e: any) {
  if (e.rowType === 'data' && e.column.dataField === 'attending' && e.event.target.nodeName === 'U') {
    e.component.editRow(e.row.rowIndex);
  }
}

function startNewRow(e: any) {
  e.data.category = 1; // scheduled
  e.component.option('editing.popup.title', 'Adding Attendance');
}

function startEditing(e: any) {
  const component = e.component;
  component.beginUpdate();
  if (e.data && typeof e.data === 'object') {
    component.option('editing.popup.title', popupTitle(e.data.attending__attendee__infos__names__original, editingEnabled.value));
  }
  component
    .option('columns')
    .forEach((column: any) => component.columnOption(column.dataField, 'allowEditing', editingEnabled.value));
  component.endUpdate();
}

function titleHeader(e: any) {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.title = e.column.dataHtmlTitle;
}

// ---------------------------------------------------------------- columns

const SORT_HINT = 'hold the "Shift" key and click to apply sorting, hold the "Ctrl" key and click to cancel sorting.';
const selectedMeets = () => editor('meets')?.option('value') || [];

const attendingLookup = new CustomStore({
  key: 'id',
  load: async (options: any) => {
    const sort = grid()?.getDataSource()?.loadOptions().group;
    const args: Record<string, any> = {
      meets: selectedMeets(),
      searchOperation: options.searchOperation,
      searchValue: options.searchValue,
      searchExpr: options.searchExpr,
      start: filterIso(filters.from),
      finish: filterIso(filters.till),
    };
    const result = await api(endpoints.attendingsEndpoint, {
      data: filterDevExtremeArgs({ ...options, sort, group: undefined, groupSummary: undefined }, args),
      timeout: 10000,
    }).catch(() => {
      throw new Error('Data Loading Error for attending lookup, probably time out?');
    });
    return { data: result.data, totalCount: result.totalCount, summary: result.summary, groupCount: result.groupCount };
  },
  byKey: (key: any) => (key ? api(`${endpoints.attendingsEndpoint}${key}/`) : (undefined as any)),
});

const characterLookup = (cell: any) => ({
  store: lookupStore(endpoints.charactersEndpoint, (options) => {
    options.take = 9999;
    if (cell.data?.gathering__meet__assembly) {
      options['assemblies[]'] = cell.data.gathering__meet__assembly;
    } else {
      const slugs: string[] = editor('meets')?.option('value') || stored('selectedMeetSlugs') || [];
      const assemblies = new Set(slugs.map((slug) => meetSchedules[slug]?.assembly).filter((id) => id !== undefined));
      if (assemblies.size) options['assemblies[]'] = Array.from(assemblies);
    }
    return api(endpoints.charactersEndpoint, { data: options });
  }),
});

const gatheringLookup = (cell: any) => ({
  store: lookupStore(endpoints.gatheringsEndpoint, async (options) => {
    options['meets[]'] = cell.data?.meet ? cell.data.meet : selectedMeets();
    const result = await api(endpoints.gatheringsEndpoint, { data: options });
    (result?.data || []).forEach((gathering: any) => (gatheringMeet[gathering.id] = gathering.meet));
    return result;
  }),
});

const categoryLookup = () => ({
  store: lookupStore(endpoints.categoriesEndpoint, (options) => {
    options.type = 'attendance';
    options.take = 9999;
    return api(endpoints.categoriesEndpoint, { data: options });
  }),
});

const teamLookup = (cell: any) => ({
  store: lookupStore(endpoints.teamsEndpoint, (options) => {
    options.take = 9999;
    if (cell.data?.gathering) {
      // the popup editor offers the teams of the gathering's meet
      options.gathering = cell.data.gathering;
    } else {
      const chosen = selectedMeets();
      const slugs = chosen.length ? chosen : stored('selectedMeetSlugs');
      if (slugs?.length) options['meets[]'] = slugs;
    }
    return api(endpoints.teamsEndpoint, { data: options });
  }),
});

const assemblyLookup = {
  store: lookupStore(endpoints.assembliesEndpoint, () => api(endpoints.assembliesEndpoint)),
};
const meetLookup = {
  store: lookupStore(endpoints.meetsEndpointById, () => api(endpoints.meetsEndpointById, { data: { take: 9999 } })),
};

const lookup = (dataSource: unknown) => ({ valueExpr: 'id', displayExpr: 'display_name', dataSource });
const required = [{ type: 'required' }];
const dateTimeEditor = { type: 'datetime', dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss' };

const columns: any[] = [
  {
    dataField: 'attending',
    dataHtmlTitle: SORT_HINT,
    validationRules: required,
    calculateDisplayValue: 'attending__attendee__infos__names__original', // a string, for remoteOperations
    cellTemplate: 'attendingCell',
    placeholder: 'Select or search...',
    editorOptions: { noDataText: 'Nothing! Ever enrolled?' },
    lookup: { valueExpr: 'id', displayExpr: 'attending_label', dataSource: { store: attendingLookup } },
  },
  {
    dataField: 'character',
    dataHtmlTitle: SORT_HINT,
    validationRules: required,
    // keeps the gathering's default character from overwriting a chosen one
    setCellValue: (newData: any, value: any) => {
      if (value) newData.character = value;
    },
    lookup: lookup(characterLookup),
  },
  {
    dataField: 'gathering',
    dataHtmlTitle: SORT_HINT,
    validationRules: required,
    caption: 'Gathering in Meet',
    placeholder: 'Select or search...',
    calculateDisplayValue: 'gathering__display_name',
    setCellValue: (newData: any, value: any, currentData: any) => {
      if (!value) return;
      newData.gathering = value;
      const meet = gatheringMeet[value];
      if (meet && !currentData.character && meetData[meet]) newData.character = meetData[meet][1];
    },
    lookup: { valueExpr: 'id', displayExpr: 'gathering_label', dataSource: gatheringLookup },
  },
  {
    dataField: 'gathering__meet__assembly',
    dataHtmlTitle: SORT_HINT,
    groupIndex: 0,
    validationRules: required,
    caption: 'Group (Assembly)',
    setCellValue: (newData: any, value: any) => {
      newData.assembly = value;
      newData.meet = null;
      newData.character = null;
      newData.team = null;
    },
    lookup: lookup(assemblyLookup),
  },
  {
    dataField: 'gathering__meet',
    dataHtmlTitle: SORT_HINT,
    visible: false,
    validationRules: required,
    caption: 'Meet',
    lookup: lookup(meetLookup),
  },
  {
    dataField: 'category',
    dataHtmlTitle: SORT_HINT,
    validationRules: required,
    editorOptions: { showClearButton: true },
    lookup: lookup(categoryLookup),
  },
  {
    dataField: 'team',
    dataHtmlTitle: SORT_HINT,
    visible: false,
    editorOptions: { showClearButton: true },
    lookup: lookup(teamLookup),
  },
  {
    dataField: 'start',
    dataHtmlTitle: SORT_HINT,
    caption: 'Time in',
    visible: false,
    dataType: 'datetime',
    editorOptions: { ...dateTimeEditor, showClearButton: true },
  },
  {
    dataField: 'finish',
    dataHtmlTitle: SORT_HINT,
    caption: 'Time out',
    visible: false,
    dataType: 'datetime',
    editorOptions: dateTimeEditor,
  },
  {
    dataField: 'file_path',
    visible: false,
    caption: 'check out signature',
    width: 100,
    allowFiltering: false,
    allowSorting: false,
    allowGrouping: false,
    cellTemplate: 'signatureCell',
  },
  { dataField: 'infos.note', width: '10%', allowGrouping: false, caption: 'Note', dataType: 'string' },
];

onMounted(() => meets.isLoaded() || meets.isLoading() || meets.load());
</script>
