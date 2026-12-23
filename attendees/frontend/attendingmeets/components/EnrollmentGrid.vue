<!-- Who is enrolled in the filtered meets: list, edit in a popup, export, and merge two ticked people. -->
<template>
  <DxDataGrid
    id="attendingmeets-datagrid-container"
    ref="grid"
    v-bind="gridOptions"
    :data-source="dataSource"
    :columns="columns"
    @cell-prepared="onCellPrepared"
    @cell-click="onCellClick"
    @selection-changed="onSelectionChanged"
    @toolbar-preparing="onToolbarPreparing"
    @init-new-row="onInitNewRow"
    @editing-start="onEditingStart"
    @exporting="onExporting"
  >
    <DxEditing
      :allow-updating="editingEnabled"
      :allow-adding="editingEnabled"
      :allow-deleting="editingEnabled"
      mode="popup"
      :texts="EDIT_TEXTS"
      :popup="editPopup"
      :form="editForm"
    />

    <template #attendingCell="{ data }">
      <span>
        <a title="Click to open a new page of the attendee info" target="_blank" :href="`/persons/attendee/${data.data.attendee_id}`">(Info)</a>{{ ' ' }}<u title="click to see the enrollment details" role="button">{{ data.displayValue }}</u>
      </span>
    </template>
    <template #registrantCell="{ data }">
      <span v-if="data.displayValue">
        <span>{{ data.displayValue }}</span>{{ ' ' }}<a title="Click to open a new page of the registrant info" target="_blank" :href="`/persons/attendee/${data.data.registrant_attendee_id}`">(Info)</a>
      </span>
      <span v-else />
    </template>
    <template #gradeCell="{ data }">
      <span>{{ data.displayValue ? gradeName(data.displayValue) : '' }}</span>
    </template>
  </DxDataGrid>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxDataGrid, DxEditing } from 'devextreme-vue/data-grid';
import { exportDataGrid } from 'devextreme/excel_exporter';
import { datagridStorageKeys } from '../../shared/utilities';
import { blankEmptyCell, newRow, peopleToMerge } from '../logic';
import type { MeetRules } from '../types';

const props = defineProps<{
  dataSource: object;
  columns: any[];
  editingEnabled: boolean;
  canMerge: boolean;
  meets: string[];
  rules: MeetRules;
  gradeName: (value: string) => string;
}>();
const emit = defineEmits<{ merge: [oneId: string, otherId: string]; reset: [] }>();

const grid = ref<InstanceType<typeof DxDataGrid>>();
const instance = () => (grid.value as any)?.instance;
let mergeButton: any = null;

const EDIT_TEXTS = {
  confirmDeleteMessage:
    'Are you sure to delete it and all its future attendances? Instead, setting the "finish" date is usually enough!',
};

// Everything below is a constant: a new object on a re-render would reset the widget's option.
const gridOptions = {
  export: {
    enabled: true,
    allowExportSelectedData: true, // needs selection mode
    texts: {
      exportAll: 'Export data only on viewed pages',
      exportSelectedRows: 'Export selected rows on viewed pages',
      exportTo: 'Export data on viewed pages',
    },
  },
  selection: { mode: 'multiple' as const, showCheckBoxesMode: 'onLongTap' as const },
  // Export the selected rows as they are held, as 21.2 did. 23.2 would otherwise ask the server for
  // them with an id filter this API ignores, and so export every row.
  loadItemsOnExportingSelectedItems: false,
  searchPanel: { visible: true, width: 150, placeholder: 'search attending or team/category ...' },
  allowColumnReordering: true,
  columnAutoWidth: true,
  allowColumnResizing: true,
  columnResizingMode: 'nextColumn' as const,
  hoverStateEnabled: true,
  rowAlternationEnabled: true,
  remoteOperations: { groupPaging: true },
  paging: { pageSize: 20 },
  pager: {
    visible: true,
    allowedPageSizes: [20, 100, 9999],
    showPageSizeSelector: true,
    showInfo: true,
    showNavigationButtons: true,
  },
  stateStoring: {
    enabled: true,
    type: 'sessionStorage' as const,
    storageKey: datagridStorageKeys.datagridAttendingmeetsListView,
  },
  loadPanel: { message: 'Fetching...', enabled: true },
  wordWrapEnabled: false,
  width: '100%',
  grouping: { autoExpandAll: true },
  groupPanel: { visible: true },
  columnChooser: { enabled: true, mode: 'select' as const },
  sorting: { mode: 'multiple' as const },
};

// The Save button shows only while editing is on.
const showSave = (e: any) => e.component.option('toolbarItems[0].visible', props.editingEnabled);

const editPopup = {
  showTitle: true,
  title: 'attendingmeetEditingArgs',
  onContentReady: showSave,
  onShowing: showSave,
};

const editForm = {
  colCount: 2,
  items: [
    { dataField: 'meet__assembly', helpText: 'Select to filter meet and character' },
    { dataField: 'meet', helpText: "What's the activity?" },
    { dataField: 'attending', helpText: 'who?' },
    { dataField: 'character', helpText: 'define participation role' },
    { dataField: 'team', helpText: '(Optional) joining team' },
    { dataField: 'category', helpText: 'What type of participation?' },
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
};

function onCellPrepared(e: any) {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
}

/** Clicking the name opens the row; "(Info)" next to it is a link. */
function onCellClick(e: any) {
  if (e.rowType === 'data' && e.column.dataField === 'attending' && e.event.target.nodeName === 'U') {
    e.component.editRow(e.row.rowIndex);
  }
}

function onSelectionChanged(e: any) {
  mergeButton?.option('visible', Boolean(peopleToMerge(e.selectedRowsData)));
}

function onToolbarPreparing(e: any) {
  const items = e.toolbarOptions.items;
  if (props.canMerge) {
    items.unshift({
      location: 'after',
      widget: 'dxButton',
      options: {
        text: 'Merge 2 selected…',
        icon: 'group',
        visible: false,
        hint: 'Merge the two selected rows into one record of one person',
        onInitialized: (args: any) => {
          mergeButton = args.component;
        },
        onClick: () => {
          const people = peopleToMerge(instance().getSelectedRowsData());
          if (people) emit('merge', ...people);
        },
      },
    });
  }
  items.unshift({
    location: 'after',
    widget: 'dxButton',
    options: {
      hint: 'Reset Sort/Group/Columns/Meets/Character/Time settings',
      icon: 'clearsquare',
      onClick() {
        if (window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets/Character/Time) in this page?')) {
          instance().state(null);
          emit('reset');
        }
      },
    },
  });
}

function onInitNewRow(e: any) {
  newRow(e.data, props.meets, props.rules);
  e.component.option('editing.popup.title', 'Adding AttendingMeet');
}

function onEditingStart(e: any) {
  const table = e.component;
  table.beginUpdate();
  if (e.data && typeof e.data === 'object') {
    const title = props.editingEnabled
      ? `Editing enrollment: ${e.data.attending__attendee || ''}`
      : `Read only Info: ${e.data.attending__attendee || ''} (enable editing for modifications)`;
    table.option('editing.popup.title', title);
  }
  table.option('columns').forEach((column: any) => {
    table.columnOption(column.dataField, 'allowEditing', props.editingEnabled);
  });
  table.endUpdate();
}

/** DevExtreme 21.2 exported by itself to "DataGrid.xlsx"; 23.2 leaves that to the page. */
async function onExporting(e: any) {
  e.cancel = true;
  const [excel, saver] = await Promise.all([import('exceljs'), import('file-saver')]);
  const ExcelJS: any = (excel as any).default || excel;
  const saveAs: any = (saver as any).saveAs || (saver as any).default;
  const workbook = new ExcelJS.Workbook();
  await exportDataGrid({
    component: e.component,
    worksheet: workbook.addWorksheet('Sheet'),
    selectedRowsOnly: e.selectedRowsOnly,
    autoFilterEnabled: false,
    customizeCell: blankEmptyCell,
  });
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/octet-stream' }), 'DataGrid.xlsx');
}

defineExpose({
  refresh: () => instance()?.refresh(),
  clearSelection: () => instance()?.clearSelection(),
  pageSize: (): number | undefined => instance()?.pageSize(),
});
</script>
