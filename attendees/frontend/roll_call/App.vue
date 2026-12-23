<template>
  <div class="roster-container">
    <div class="d-flex justify-content-between">
      <div class="d-flex">
        <h3>Roster 點名單</h3>
      </div>
      <div class="d-flex">
        <a
          target="_blank"
          href="/persons/attendee/new?familyName=without"
          style="padding: 5px; text-decoration: none; height: 1.6rem"
          role="button"
          class="btn btn-outline-success btn-sm add-attendee"
          title="add a new attendee without assigning families in a new tab"
          aria-label="+ Attendee"
        >
          <span class="fas fa-user-plus" aria-hidden="true"></span>
          Add Attendee
        </a>
      </div>
    </div>

    <SignaturePopup ref="signature" />

    <form ref="filtersElement" class="filters-dxform" @submit.prevent>
      <DxForm ref="filtersForm" :col-count="12" :items="filterItems" />
    </form>

    <DxDataGrid
      id="attendances-datagrid-container"
      ref="gridComponent"
      :data-source="attendances"
      :columns="columns"
      :sorting="{ mode: 'multiple' }"
      :search-panel="searchPanel"
      :filter-row="filterRow"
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
      :load-panel="loadPanel"
      :word-wrap-enabled="true"
      width="100%"
      :grouping="grouping"
      :group-panel="groupPanel"
      :column-chooser="columnChooser"
      :editing="editing"
      :on-toolbar-preparing="addToolbarButtons"
      :on-cell-click="openDetails"
      :on-init-new-row="startNewRow"
      :on-editing-start="startEditing"
      :on-cell-prepared="titleHeader"
    >
      <template #photoCell="{ data }">
        <a target="_blank" :href="`/persons/attendee/${data.data.attendee_id}`">
          <img class="attendee-photo-img" :src="data.value" />
        </a>
      </template>
      <template #attendingCell="{ data }">
        <RollCallCell
          :cell="data"
          :file="signatureOf(data.data)"
          :show-check-out="showCheckOut[data.data.id] ?? !!data.data.start"
          :category-names="categoryNames"
          @press="(button, event) => press(data, button, event)"
        />
      </template>
      <template #signatureCell="{ data }">
        <img v-if="data.value" :src="data.value" />
      </template>
      <template #gradeCell="{ data }">
        <span v-if="data.displayValue">{{ gradeConverter[parseInt(data.displayValue)] }}</span>
      </template>
    </DxDataGrid>
  </div>
</template>

<script setup lang="ts">
/** Single-gathering roll call: pick a meet and one of its gatherings, then take attendance. */
import { onMounted, reactive, ref } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { DxForm } from 'devextreme-vue/form';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { confirm } from 'devextreme/ui/dialog';
import RollCallCell from './components/RollCallCell.vue';
import SignaturePopup from './components/SignaturePopup.vue';
import { confirmMessageHtml, planRollCall, type Changes, type RollCallButton } from './logic/rollCall';
import { api, attendanceStore, lookupStore } from '../shared/attendanceApi';
import {
  dateOrderRule,
  describeSchedules,
  filterIso,
  setHelpText,
  tillAfterFrom,
  type MeetSchedule,
} from '../shared/attendanceSchedule';
import {
  accessItemFromSessionStorage,
  datagridStorageKeys,
  debounce,
  filterDevExtremeArgs,
} from '../shared/utilities';

const props = defineProps<{ dataset: Record<string, string> }>();
const endpoints = props.dataset;
const gradeConverter = JSON.parse(document.getElementById('organization-grade-converter')?.textContent || '[]');

const stored = (key: string, value?: unknown) =>
  accessItemFromSessionStorage(datagridStorageKeys.rollCallListViewOpts, key, value);

const filtersElement = ref<HTMLFormElement | null>(null);
const filtersForm = ref<InstanceType<typeof DxForm> | null>(null);
const gridComponent = ref<InstanceType<typeof DxDataGrid> | null>(null);
const signature = ref<InstanceType<typeof SignaturePopup> | null>(null);
const form = () => (filtersForm.value as any)?.instance;
const editor = (name: string) => form()?.getEditor(name);
const grid = () => (gridComponent.value as any)?.instance;

/** What the filter editors hold. Not reactive: only requests read it. */
const filters = {
  from: new Date(new Date().setDate(new Date().getDate() - 1)) as Date | null,
  till: new Date(new Date().setDate(new Date().getDate() + 6)) as Date | null,
  meet: null as string | null,
  gathering: null as number | null,
};

const meetSchedules: Record<string, MeetSchedule> = {};
const meetsBySlug = new Map<string, any>();
/** Attendance statuses by id, and the check-out buttons shown ahead of the save that reloads the row. */
const categoryNames = reactive<Record<number, string>>({});
const showCheckOut = reactive<Record<number, boolean>>({});
const signatureFiles = reactive<Record<number, string>>({});
const signatureOf = (row: any): string => signatureFiles[row.id] || row.file_path || '';

// ---------------------------------------------------------------- filter form

const DEFAULT_MEET_HELP = "Can't show schedules when multiple selected. Select single one to view its schedules.";

const meets = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const result = await api(endpoints.meetsEndpointBySlug, {
        data: {
          take: 999,
          start: filterIso(filters.from),
          finish: filterIso(filters.till),
          grouping: 'assembly_name',
          model: 'attendance', // meets without attendances are of no use here
        },
      });
      for (const group of result.data || []) {
        for (const meet of group.items || [group]) {
          meetSchedules[meet.slug] = {
            meetStart: meet.start,
            meetFinish: meet.finish,
            rules: meet.schedule_rules,
            assembly: meet.assembly,
          };
          meetsBySlug.set(meet.slug, meet);
        }
      }
      // Once the list is in the selector, put back the meet chosen last time.
      const selected = stored('selectedMeetSlugs');
      if (selected) setTimeout(() => editor('meets')?.option('value', selected));
      return result.data;
    },
    byKey: (key: any) => meetsBySlug.get(key) as any,
  }),
});

const gatherings = new DataSource({
  store: new CustomStore({
    key: 'id',
    load: async (options: any) => {
      if (!filters.meet) return [];
      const data: Record<string, any> = {
        take: 9999,
        meets: [filters.meet],
        start: filterIso(filters.from),
        finish: filterIso(filters.till),
      };
      if (options.searchValue) {
        data.searchValue = options.searchValue;
        data.searchOperation = options.searchOperation;
        data.searchExpr = options.searchExpr;
      }
      return (await api(endpoints.gatheringsEndpoint, { data })).data;
    },
    byKey: (key: any) => api(`${endpoints.gatheringsEndpoint}${key}/`),
  }),
});

function datesChanged(side: 'from' | 'till', value: Date | null) {
  filters[side] = value;
  editor('gatherings').option('value', null);
  gatherings.reload();
}

function meetChanged(value: string | null) {
  filters.meet = value;
  editor('gatherings').option('value', null);
  form().validate();
  setHelpText(filtersElement.value, 'selected-meets', DEFAULT_MEET_HELP);

  if (value && Object.keys(meetSchedules).length > 0) {
    gatherings.reload();
    stored('selectedMeetSlugs', value);
    grid().refresh();
    const schedule = meetSchedules[value];
    if (schedule) setHelpText(filtersElement.value, 'selected-meets', describeSchedules(schedule).text);
  }
}

function gatheringChanged(value: number | null) {
  filters.gathering = value;
  stored('selectedGatheringId', value);
  form().validate();
  if (value && filters.meet) grid()?.refresh();
}

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const dateItem = (side: 'from' | 'till', label: string, inOrder: (value: Date | null) => boolean) => ({
  colSpan: 2,
  cssClass: `filter-${side}`,
  dataField: `filter-${side}`,
  helpText: `mm/dd/yyyy in ${timeZone} timezone`,
  validationRules: [{ type: 'required' as const }, dateOrderRule(inOrder)],
  label: { location: 'top' as const, text: label },
  editorType: 'dxDateBox' as const,
  editorOptions: {
    value: filters[side],
    type: 'datetime',
    onValueChanged: (e: any) => datesChanged(side, e.value),
  },
});

const filterItems = [
  dateItem('from', 'From (mm/dd/yyyy)', (value) => tillAfterFrom(value, filters.till)),
  dateItem('till', 'Till(exclude)', (value) => tillAfterFrom(filters.from, value)),
  {
    dataField: 'meets',
    colSpan: 3,
    helpText: "Can't show schedules yet. Select one to view its schedules",
    cssClass: 'selected-meets',
    validationRules: [{ type: 'required' as const }],
    label: { location: 'top' as const, text: 'Select activity(meet)' },
    editorType: 'dxSelectBox' as const,
    editorOptions: {
      valueExpr: 'slug',
      displayExpr: 'display_name',
      searchEnabled: false,
      grouped: true,
      dataSource: meets,
      onValueChanged: (e: any) => meetChanged(e.value),
    },
  },
  {
    dataField: 'gatherings',
    colSpan: 5,
    helpText: 'Select one to filter results',
    cssClass: 'selected-gatherings',
    validationRules: [{ type: 'required' as const }],
    label: { location: 'top' as const, text: 'Select a gathering' },
    editorType: 'dxSelectBox' as const,
    editorOptions: {
      valueExpr: 'id',
      displayExpr: 'display_name', // the gatherings api searches display_name only
      searchEnabled: true,
      dataSource: gatherings,
      onValueChanged: (e: any) => gatheringChanged(e.value),
    },
  },
];

// ---------------------------------------------------------------- attendances

async function loadAttendances(loadOptions: any) {
  const { meet, gathering, from, till } = filters;
  if (!(meet && gathering && from && till)) return { data: [], totalCount: 0, groupCount: 0 };

  const args: Record<string, any> = {
    start: filterIso(from),
    finish: filterIso(till),
    meets: [meet],
    gatherings: [gathering],
    photoInsteadOfGatheringAssembly: true,
  };
  const state = grid()?.state();
  if (state) {
    args.take = state.pageSize;
    args.skip = state.pageSize * state.pageIndex;
  }
  let result: any;
  try {
    result = await api(endpoints.attendancesEndpoint, {
      data: filterDevExtremeArgs(loadOptions, args),
      timeout: 60000,
    });
  } catch {
    throw new Error('Data Loading Error for attendances datagrid, probably time out?');
  }
  // Fresh rows say themselves what is checked and signed, so forget what was assumed for the old ones.
  [showCheckOut, signatureFiles].forEach((assumed) => Object.keys(assumed).forEach((id) => delete assumed[Number(id)]));
  return { data: result.data, totalCount: result.totalCount, summary: result.summary, groupCount: result.groupCount };
}

const attendances = {
  store: attendanceStore({
    endpoint: endpoints.attendancesEndpoint,
    load: loadAttendances,
    removeUrl: (key) => `${endpoints.attendancesEndpoint}${key}`,
    updated: (key, result) => {
      if (result?.file_path) signatureFiles[key] = result.file_path;
    },
  }),
};

// ---------------------------------------------------------------- roll call

const saveSoon = debounce(500, () => grid().saveEditData());

function save(rowIndex: number, changes: Changes) {
  changes.forEach(([field, value]) => grid().cellValue(rowIndex, field, value));
  saveSoon();
}

function signatureRequiredAt(): string | null | undefined {
  const slug = editor('meets')?.option('value') || stored('selectedMeetSlugs');
  return slug ? meetsBySlug.get(slug)?.infos?.signature_required_at : null;
}

async function press(cell: any, button: RollCallButton, event: MouseEvent) {
  const box = event.currentTarget as HTMLInputElement;
  const { rowIndex, data: row } = cell;
  const file = signatureOf(row);
  const checked = box.checked;
  const plan = planRollCall({
    button,
    checked,
    signatureRequiredAt: signatureRequiredAt(),
    hasSignature: !!file,
    attendeeName: String(cell.displayValue ?? '').trim(),
  });
  const apply = (changes: Changes) => {
    if (button === 'checkIn') showCheckOut[row.id] = checked;
    if (button === 'checkIn' && !checked) {
      const out = box.parentElement?.querySelector<HTMLInputElement>('input[value="checkOut"]');
      if (out) out.checked = false;
    }
    save(rowIndex, changes);
  };

  if (plan.step === 'save') {
    apply(plan.changes());
  } else if (plan.step === 'sign') {
    signature.value?.open({
      title: plan.title,
      onSign: (encodedFile) => apply(plan.changes(encodedFile)),
      onCancel: () => (box.checked = false),
    });
  } else if (await confirm(confirmMessageHtml(plan.message, file), plan.title)) {
    apply(plan.changes());
  } else {
    box.checked = true;
  }
}

// ---------------------------------------------------------------- grid

const searchPanel = { visible: true, width: 150, placeholder: 'search name or notes ...' };
const filterRow = { visible: true };
const remoteOperations = { groupPaging: true };
const paging = { pageSize: 40 };
const pager = {
  visible: true,
  allowedPageSizes: [20, 40, 200, 9999],
  showPageSizeSelector: true,
  showInfo: true,
  showNavigationButtons: true,
};
const stateStoring = { enabled: true, type: 'sessionStorage' as const, storageKey: datagridStorageKeys.rollCallListView };
const loadPanel = { message: 'Fetching...', enabled: true };
const grouping = { autoExpandAll: true };
const groupPanel = { visible: true };
const columnChooser = { enabled: true, mode: 'select' as const };

const editing = {
  allowUpdating: false,
  allowAdding: false,
  allowDeleting: false,
  texts: {
    confirmDeleteMessage:
      'Are you sure to delete it and all its future attendances? Instead, setting the "finish" date is usually enough!',
  },
  mode: 'popup' as const,
  popup: { showTitle: true, title: 'attendanceEditingArgs' },
  form: {
    items: [
      { dataField: 'attending', helpText: 'who?' },
      { dataField: 'character', helpText: 'define participation role' },
      { dataField: 'team', helpText: '(Optional) joining team' },
      { dataField: 'category', helpText: 'attendance status' },
      { dataField: 'start', helpText: 'participation start time in browser timezone' },
      { dataField: 'finish', helpText: 'participation end time in browser timezone' },
      {
        dataField: 'infos.note',
        helpText: 'special memo',
        editorType: 'dxTextArea' as const,
        colSpan: 2,
        editorOptions: { autoResizeEnabled: true },
      },
    ],
  },
};

function addToolbarButtons(e: any) {
  e.toolbarOptions.items.unshift(
    {
      location: 'after',
      widget: 'dxButton',
      options: {
        hint: 'add existing attendee',
        icon: 'add',
        onClick: () => {
          if (editor('gatherings').option('value')) {
            grid().addRow();
          } else {
            alert('Please select a gathering first!');
          }
        },
      },
    },
    {
      location: 'after',
      widget: 'dxButton',
      options: {
        hint: 'Reset Sort/Group/Columns/Meets settings',
        icon: 'clearsquare',
        onClick: () => {
          if (window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets) in this page?')) {
            grid().state(null);
            window.sessionStorage.removeItem(datagridStorageKeys.rollCallListViewOpts);
            editor('meets').option('value', null);
          }
        },
      },
    },
  );
}

function openDetails(e: any) {
  if (e.rowType === 'data' && e.column.dataField === 'attending' && e.event.target.nodeName === 'U') {
    e.component.editRow(e.row.rowIndex);
  }
}

function startNewRow(e: any) {
  e.data.gathering = editor('gatherings').option('value');
  e.data.category = 1; // scheduled
  e.component.option('editing.popup.title', `Adding Attendance for ${editor('gatherings').option('text')}`);
}

function startEditing(e: any) {
  const component = e.component;
  component.beginUpdate();
  if (e.data && typeof e.data === 'object') {
    component.option('editing.popup.title', `Editing Attendance of ${e.data.attending__attendee__infos__names__original}`);
  }
  component.option('columns').forEach((column: any) => component.columnOption(column.dataField, 'allowEditing', true));
  component.endUpdate();
}

function titleHeader(e: any) {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.title = e.column.dataHtmlTitle;
}

// ---------------------------------------------------------------- columns

const SORT_HINT = 'hold the "Shift" key and click to apply sorting, hold the "Ctrl" key and click to cancel sorting.';
const chosenMeet = () => editor('meets')?.option('value');

const attendingLookup = new CustomStore({
  key: 'id',
  load: async (options: any) => {
    const args: Record<string, any> = { meets: [chosenMeet()] };
    const sort = grid()?.getDataSource()?.loadOptions().group;
    if (options.searchValue) {
      // a search is for somebody who is not in the chosen gathering yet
      args.searchValue = options.searchValue;
      args.searchExpr = options.searchExpr;
      args.searchOperation = options.searchOperation;
    } else {
      args.start = filterIso(filters.from);
      args.finish = filterIso(filters.till);
      if (filters.gathering) args.gatherings = [filters.gathering];
    }
    const result = await api(endpoints.attendingsEndpoint, {
      data: filterDevExtremeArgs({ ...options, sort, group: undefined, groupSummary: undefined }, args),
      timeout: 10000,
    }).catch(() => {
      throw new Error('Data Loading Error for attending lookup, probably time out?');
    });
    return {
      data: result.data,
      totalCount: result.totalCount,
      summary: result.summary,
      groupCount: result.groupCount,
    };
  },
  byKey: (key: any) => (key ? api(`${endpoints.attendingsEndpoint}${key}/`) : (undefined as any)),
});

const characterLookup = () => ({
  store: lookupStore(endpoints.charactersEndpoint, (options) => {
    options.take = 9999;
    const slug = chosenMeet() || stored('selectedMeetSlugs');
    const assembly = meetSchedules[slug]?.assembly;
    if (assembly !== undefined) options['assemblies[]'] = [assembly];
    return api(endpoints.charactersEndpoint, { data: options });
  }),
});

const categoryLookup = () => ({
  store: lookupStore(endpoints.categoriesEndpoint, async (options) => {
    options.type = 'attendance';
    options.take = 9999;
    const result = await api(endpoints.categoriesEndpoint, { data: options });
    (result.data || []).forEach((category: any) => (categoryNames[category.id] = category.display_name));
    return result.data;
  }),
});

const teamLookup = (cell: any) => ({
  store: lookupStore(endpoints.teamsEndpoint, (options) => {
    options.take = 9999;
    if (cell.data?.gathering) {
      // the popup editor offers the teams of the gathering's meet
      options.gathering = cell.data.gathering;
    } else {
      const meet = chosenMeet();
      const slugs = meet ? [meet] : stored('selectedMeetSlugs');
      if (slugs?.length) options['meets[]'] = slugs;
    }
    return api(endpoints.teamsEndpoint, { data: options });
  }),
});

const dateTimeEditor = { type: 'datetime', dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss' };

const columns: any[] = [
  { dataField: 'photo', width: 100, allowFiltering: false, allowSorting: false, allowGrouping: false, cellTemplate: 'photoCell' },
  {
    dataField: 'attending',
    dataHtmlTitle: SORT_HINT,
    sortOrder: 'asc',
    width: 200,
    validationRules: [{ type: 'required' }],
    calculateDisplayValue: 'attending__attendee__infos__names__original', // a string, for remoteOperations
    cellTemplate: 'attendingCell',
    lookup: { valueExpr: 'id', displayExpr: 'attending_label', dataSource: { store: attendingLookup } },
  },
  {
    dataField: 'character',
    dataHtmlTitle: SORT_HINT,
    validationRules: [{ type: 'required' }],
    lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: characterLookup },
  },
  {
    dataField: 'category',
    caption: 'Status',
    visible: false,
    validationRules: [{ type: 'required' }],
    lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: categoryLookup },
  },
  {
    dataField: 'team',
    dataHtmlTitle: SORT_HINT,
    editorOptions: { showClearButton: true },
    lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: teamLookup },
  },
  { dataField: 'start', caption: 'Time in', dataType: 'datetime', editorOptions: dateTimeEditor },
  { dataField: 'finish', caption: 'Time out', dataType: 'datetime', editorOptions: dateTimeEditor },
  {
    dataField: 'file_path',
    caption: 'signature',
    width: 100,
    allowFiltering: false,
    allowSorting: false,
    allowGrouping: false,
    cellTemplate: 'signatureCell',
  },
  {
    dataField: 'attending__attendee__infos__fixed__grade',
    dataHtmlTitle: SORT_HINT,
    caption: 'Grade',
    visible: false,
    cellTemplate: 'gradeCell',
  },
  {
    dataField: 'attending__attendee__infos__fixed__food_pref',
    allowGrouping: false,
    visible: false,
    caption: 'Food pref',
    dataType: 'string',
    editorOptions: { autoResizeEnabled: true },
  },
  { dataField: 'infos.note', caption: 'Note', dataType: 'string', editorOptions: { autoResizeEnabled: true } },
  { dataField: 'encoded_file', allowFiltering: false, allowSorting: false, allowGrouping: false, dataType: 'string', visible: false },
];

onMounted(() => meets.reload());
</script>
