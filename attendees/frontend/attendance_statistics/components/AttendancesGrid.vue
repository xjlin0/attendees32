<script setup lang="ts">
import { DxDataGrid } from 'devextreme-vue/data-grid';
import CustomStore from 'devextreme/data/custom_store';
import { exportDataGrid } from 'devextreme/excel_exporter';
import { datagridStorageKeys } from '../../shared/utilities';

const props = defineProps<{ load: (loadOptions: any) => Promise<any> }>();
const emit = defineEmits<{ ready: [grid: any]; reset: [] }>();

const dataSource = {
  store: new CustomStore({ key: 'attending__attendee', load: (loadOptions: any) => props.load(loadOptions) }),
};

const columns = [
  {
    dataField: 'attendee',
    sortIndex: 1,
    sortOrder: 'asc' as const,
    dataHtmlTitle:
      'hold the "Shift" key and click to apply sorting, hold the "Ctrl" key and click to cancel sorting.',
    width: '30%',
    calculateDisplayValue: 'attending_name', // can't use a function with remoteOperations
    cellTemplate: 'attendeeCell',
    placeholder: 'Select or search...',
    editorOptions: { noDataText: 'Nothing! Ever enrolled?' },
    lookup: {}, // required for the search text to be highlighted
  },
  { dataField: 'count', sortIndex: 0, sortOrder: 'desc' as const, allowGrouping: false, caption: 'Attendance Count', dataType: 'number' as const },
  { dataField: 'characters', allowGrouping: false, caption: 'Characters', dataType: 'string' as const },
  { dataField: 'teams', allowGrouping: false, caption: 'Teams', dataType: 'string' as const },
];

const exportOptions = {
  enabled: true,
  allowExportSelectedData: true,
  texts: { exportAll: 'Export all data', exportSelectedRows: 'Export selected rows' },
};
const selection = { mode: 'multiple' as const, showCheckBoxesMode: 'onLongTap' as const };
const searchPanel = { visible: true, width: 150, placeholder: 'search name...' };
const stateStoring = {
  enabled: true,
  type: 'sessionStorage' as const,
  storageKey: datagridStorageKeys.attendanceStatisticsListView,
};
const sorting = { mode: 'multiple' as const };
const loadPanel = { message: 'Fetching...', enabled: true };
const columnChooser = { enabled: true, mode: 'select' as const };

const onInitialized = (e: any) => {
  // Export the selected rows as loaded. The stats endpoint only searches names, so asking it for them by key finds none.
  e.component.option('loadItemsOnExportingSelectedItems', false);
  emit('ready', e.component);
};

const onToolbarPreparing = (e: any) => {
  e.toolbarOptions.items.unshift({
    location: 'after',
    widget: 'dxButton',
    options: {
      hint: 'Reset Sort/Group/Columns/Meets/Character/Time settings',
      icon: 'clearsquare',
      onClick: () => emit('reset'),
    },
  });
};

const onCellPrepared = (e: any) => {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
};

const onExporting = async (e: any) => {
  e.cancel = true;
  const [{ default: ExcelJS }, { saveAs }] = await Promise.all([import('exceljs'), import('file-saver')]);
  const workbook = new ExcelJS.Workbook();
  await exportDataGrid({
    component: e.component,
    worksheet: workbook.addWorksheet('Sheet'),
    autoFilterEnabled: true,
    selectedRowsOnly: e.selectedRowsOnly,
  });
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/octet-stream' }), 'DataGrid.xlsx');
};
</script>

<template>
  <DxDataGrid
    id="attendances-datagrid-container"
    :data-source="dataSource"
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
    :remote-operations="true"
    :state-storing="stateStoring"
    :sorting="sorting"
    :load-panel="loadPanel"
    :word-wrap-enabled="false"
    width="100%"
    :column-chooser="columnChooser"
    @initialized="onInitialized"
    @toolbar-preparing="onToolbarPreparing"
    @cell-prepared="onCellPrepared"
    @exporting="onExporting"
  >
    <template #attendeeCell="{ data: cell }">
      <span>
        <a title="Click to open a new page of the attendee info" target="_blank" :href="`/persons/attendee/${cell.data.attending__attendee}`">(Info)</a> <span>{{ cell.displayValue }}</span>
        <template v-if="cell.data.attending_name.includes(' by ')">
          {{ ' ' }}<a title="Click to open a new page of the registrant info" target="_blank" :href="`/persons/attendee/${cell.data.attending__registration__registrant_id}`">(Info)</a>
        </template>
      </span>
    </template>
  </DxDataGrid>
</template>
