<!-- "Usually joins": the activities this person is enrolled in, grouped by assembly. -->
<template>
  <DxDataGrid
    id="attendingmeet-datagrid-container"
    ref="grid"
    :data-source="dataSource"
    :columns="columns"
    v-bind="editingOption"
    :allow-column-reordering="true"
    :column-auto-width="true"
    :allow-column-resizing="true"
    column-resizing-mode="nextColumn"
    :row-alternation-enabled="true"
    :hover-state-enabled="true"
    :column-chooser="columnChooser"
    :load-panel="loadPanel"
    :word-wrap-enabled="true"
    :grouping="grouping"
    :summary="summary"
    :sort-by-group-summary-info="sortByGroupSummaryInfo"
    @init-new-row="onInitNewRow"
    @row-inserted="onRowInserted"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import type { Page } from '../page';
import {
  assemblyStore,
  attendanceCategoryStore,
  attendingMeetStore,
  attendingStore,
  characterStore,
  meetStore,
  teamStore,
} from '../stores/records';

const props = defineProps<{ page: Page }>();
/** The activities on offer, once known: the nearest-neighbors popup filters by them. */
const emit = defineEmits<{ meets: [meets: any[]] }>();

const page = props.page;
const grid = ref<any>(null);

let majorCharacters: Record<string, unknown> | null = null;
let meetsReported = false;

/** The first list of activities is sorted by assembly and name, and remembered. */
const onMeets = (meets: any[]) => {
  if (majorCharacters === null) {
    majorCharacters = Object.fromEntries(meets.map((meet) => [meet.id, meet.major_character]));
  }
  if (!meetsReported) {
    meetsReported = true;
    meets.sort(
      (a, b) => a.assembly_name.localeCompare(b.assembly_name) || a.display_name.localeCompare(b.display_name),
    );
    emit(
      'meets',
      meets.map(({ id, assembly_name, slug, display_name }) => ({ id, assembly_name, slug, display_name })),
    );
  }
};

const dataSource = { store: attendingMeetStore(page) };

const byAssembly = (options: any) => (options.data ? { 'assemblies[]': options.data.meet__assembly } : null);
const datetime = {
  validationRules: [{ type: 'required' }],
  dataType: 'datetime',
  format: 'MM/dd/yyyy',
  editorOptions: { type: 'datetime', dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss' },
};
const named = { valueExpr: 'id', displayExpr: 'display_name' };

const columns = [
  {
    dataField: 'attending',
    validationRules: [{ type: 'required' }],
    visible: false,
    lookup: { valueExpr: 'id', displayExpr: 'attending_label', dataSource: { store: attendingStore(page) } },
  },
  {
    dataField: 'meet__assembly',
    groupIndex: 0,
    validationRules: [{ type: 'required' }],
    caption: 'Group (Assembly)',
    setCellValue: (newData: any, value: unknown) => {
      newData.meet__assembly = value;
      newData.meet = null;
      newData.character = null;
    },
    lookup: { ...named, dataSource: { store: assemblyStore(page) } },
  },
  {
    dataField: 'meet',
    caption: 'Activity (Meet)',
    validationRules: [{ type: 'required' }],
    setCellValue: (newData: any, value: any, currentData: any) => {
      newData.meet = value;
      const major = majorCharacters![value];
      if (major && currentData.character === null) newData.character = major;
    },
    lookup: {
      ...named,
      dataSource: (options: any) => ({ filter: byAssembly(options), store: meetStore(page, onMeets) }),
    },
  },
  {
    dataField: 'character',
    validationRules: [{ type: 'required' }],
    lookup: {
      ...named,
      dataSource: (options: any) => ({ filter: byAssembly(options), store: characterStore(page) }),
    },
  },
  {
    dataField: 'category',
    validationRules: [{ type: 'required' }],
    editorOptions: { showClearButton: true },
    lookup: { ...named, dataSource: () => ({ store: attendanceCategoryStore(page) }) },
  },
  { dataField: 'start', ...datetime },
  {
    dataField: 'team',
    visible: false,
    lookup: {
      ...named,
      dataSource: (options: any) => ({
        filter: options.data ? { 'meets[]': [options.data.meet] } : null,
        store: teamStore(page),
      }),
    },
  },
  { dataField: 'finish', ...datetime },
  {
    dataField: 'infos.note',
    visible: false,
    caption: 'Note',
    editorType: 'dxTextArea',
    editorOptions: { autoResizeEnabled: true },
  },
];

const editing = (enabled: boolean) => ({
  mode: 'popup' as const,
  allowUpdating: enabled,
  allowAdding: enabled,
  allowDeleting: enabled,
  popup: { showTitle: true, title: 'Editing Attendee activities' },
  texts: {
    confirmDeleteMessage:
      "Warning! Please don't delete unless it's purely typo/entry error.  For real process such as terminating activities, please set the 'finish date' to expire it instead. Otherwise mass assignments will revert the deletion.",
  },
  form: {
    items: [
      { colSpan: 2, dataField: 'attending' },
      { dataField: 'meet__assembly' },
      { dataField: 'meet' },
      { dataField: 'character', editorOptions: { showClearButton: true } },
      { dataField: 'team' },
      { dataField: 'category' },
      { dataField: 'start' },
      { dataField: 'finish' },
      { dataField: 'infos.note', helpText: 'special memo' },
    ],
  },
});

const editingOption = computed(() => (page.state.switched ? { editing: editing(page.state.editing) } : {}));

const columnChooser = { enabled: true, mode: 'select' as const };
const loadPanel = { message: 'Fetching...', enabled: true };
const grouping = { autoExpandAll: true };

const RANK = 'meet__assembly__display_order';
const summary = {
  groupItems: [{ name: RANK, column: RANK, displayFormat: 'rank: {0}', summaryType: 'custom' as const }],
  calculateCustomSummary: (options: any) => {
    if (options.name !== RANK) return;
    if (options.summaryProcess === 'start') options.totalValue = 0;
    if (options.summaryProcess === 'calculate') options.totalValue = options.value;
  },
};
const sortByGroupSummaryInfo = [{ summaryItem: RANK }];

// Fixed when the page opens: from now, for twenty years.
const defaults = {
  category: 1, // scheduled
  start: new Date().toISOString(),
  finish: new Date(new Date().setFullYear(new Date().getFullYear() + 20)).toISOString(),
};

const onInitNewRow = (e: any) => Object.assign(e.data, defaults);
const onRowInserted = (e: any) => e.component.refresh();

const handle = { refresh: () => grid.value?.instance?.refresh() };
page.grids.attendingMeet = handle;
onBeforeUnmount(() => {
  if (page.grids.attendingMeet === handle) delete page.grids.attendingMeet;
});
</script>
