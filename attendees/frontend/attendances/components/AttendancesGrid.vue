<script setup lang="ts">
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { datagridStorageKeys, getEditingEnabled } from '../../shared/utilities';
import { exportGridToExcel, exportSelectionAsHeld } from '../../shared/occasionUi';
import {
  createAttendanceStores,
  type AttendanceEndpoints,
  type AttendanceFilters,
} from '../composables/attendanceStores';

const props = defineProps<{
  endpoints: AttendanceEndpoints;
  filters: AttendanceFilters & {
    meetById: (id: number) => { major_character?: number | null } | undefined;
  };
}>();

const emit = defineEmits<{ 'reset-filters': [] }>();

let grid: any = null;
const stores = createAttendanceStores(props.endpoints, props.filters, () => grid);

const SORT_HINT = 'hold the "Shift" key and click to apply sorting, hold the "Ctrl" key and click to cancel sorting.';
const lookup = (displayExpr: string, dataSource: unknown) => ({ valueExpr: 'id', displayExpr, dataSource });
const dateTimeColumn = (dataField: string, caption: string, editorOptions: Record<string, unknown> = {}) => ({
  dataField,
  dataHtmlTitle: SORT_HINT,
  caption,
  visible: false,
  dataType: 'datetime',
  editorOptions: { type: 'datetime', ...editorOptions, dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss' },
});
const hiddenName = (dataField: string, caption: string) => ({
  dataField,
  dataHtmlTitle: SORT_HINT,
  caption,
  visible: false,
});

const columns = [
  {
    dataField: 'attending',
    sortOrder: 'asc',
    dataHtmlTitle: SORT_HINT,
    width: '30%',
    validationRules: [{ type: 'required' }],
    calculateDisplayValue: 'attending__attendee__infos__names__original', // a function can't be used remotely
    cellTemplate: 'attendingCell',
    placeholder: 'Select or search...',
    editorOptions: { noDataText: 'Nothing! Ever enrolled?' },
    lookup: lookup('attending_label', { store: stores.attendings }),
  },
  {
    dataField: 'character',
    dataHtmlTitle: SORT_HINT,
    validationRules: [{ type: 'required' }],
    // Keeps the gathering's default character from overwriting a chosen one.
    setCellValue: (newData: any, value: any) => {
      if (value) newData.character = value;
    },
    lookup: lookup('display_name', stores.characters),
  },
  {
    dataField: 'gathering',
    sortOrder: 'asc',
    width: '20%',
    dataHtmlTitle: SORT_HINT,
    validationRules: [{ type: 'required' }],
    caption: 'Gathering in Meet',
    placeholder: 'Select or search...',
    calculateDisplayValue: 'gathering__display_name',
    setCellValue: (newData: any, value: any, currentData: any) => {
      if (!value) return;
      newData.gathering = value;
      const meetId = stores.gatheringMeet.get(value);
      if (meetId && !currentData.character) {
        const meet = props.filters.meetById(meetId);
        if (meet) newData.character = meet.major_character;
      }
    },
    lookup: lookup('gathering_label', stores.gatherings),
  },
  {
    dataField: 'gathering__meet__assembly',
    dataHtmlTitle: SORT_HINT,
    groupIndex: 0,
    validationRules: [{ type: 'required' }],
    caption: 'Group (Assembly)',
    setCellValue: (newData: any, value: any) => {
      newData.assembly = value;
      newData.meet = null;
      newData.character = null;
      newData.team = null;
    },
    lookup: lookup('display_name', { store: stores.assemblies }),
  },
  {
    dataField: 'gathering__meet',
    dataHtmlTitle: SORT_HINT,
    visible: false,
    validationRules: [{ type: 'required' }],
    caption: 'Meet',
    lookup: lookup('display_name', { store: stores.meets }),
  },
  {
    dataField: 'category',
    dataHtmlTitle: SORT_HINT,
    validationRules: [{ type: 'required' }],
    editorOptions: { showClearButton: true },
    lookup: lookup('display_name', stores.categories),
  },
  {
    dataField: 'team',
    dataHtmlTitle: SORT_HINT,
    visible: false,
    editorOptions: { showClearButton: true },
    lookup: lookup('display_name', stores.teams),
  },
  dateTimeColumn('start', 'Time in', { showClearButton: true }),
  dateTimeColumn('finish', 'Time out'),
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
  hiddenName('attending__attendee__first_name', 'first name'),
  hiddenName('attending__attendee__last_name', 'last name'),
  hiddenName('attending__attendee__first_name2', 'first name 2'),
  hiddenName('attending__attendee__last_name2', 'last name 2'),
];

const gridOptions = {
  dataSource: { store: stores.attendances },
  columns,
  export: {
    enabled: true,
    allowExportSelectedData: true,
    // The menu as it read before; DevExtreme 23 appends "to Excel" by default.
    texts: { exportAll: 'Export all data', exportSelectedRows: 'Export selected rows' },
  },
  onExporting: exportGridToExcel,
  selection: { mode: 'multiple', showCheckBoxesMode: 'onLongTap' },
  searchPanel: { visible: true, width: 150, placeholder: 'search name or activities ...' },
  allowColumnReordering: true,
  columnAutoWidth: true,
  allowColumnResizing: true,
  columnResizingMode: 'nextColumn',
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
    type: 'sessionStorage',
    storageKey: datagridStorageKeys.attendancesListView,
  },
  sorting: { mode: 'multiple' },
  loadPanel: { message: 'Fetching...', enabled: true },
  wordWrapEnabled: false,
  width: '100%',
  grouping: { autoExpandAll: true },
  groupPanel: { visible: true },
  columnChooser: { enabled: true, mode: 'select' },
  editing: {
    allowUpdating: false,
    allowAdding: false,
    allowDeleting: false,
    texts: {
      confirmDeleteMessage:
        'Are you sure to delete it and all its future attendances? Instead, setting the "finish" date is usually enough!',
    },
    mode: 'popup',
    popup: {
      showTitle: true,
      title: 'attendanceEditingArgs',
      // The first button is Save, shown only while editing is enabled.
      onContentReady: (e: any) => e.component.option('toolbarItems[0].visible', getEditingEnabled()),
    },
    form: {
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
          editorType: 'dxTextArea',
          editorOptions: { autoResizeEnabled: true },
        },
      ],
    },
  },
  onInitialized: (e: any) => {
    grid = e.component;
    exportSelectionAsHeld(grid);
  },
  onCellClick: (e: any) => {
    if (e.rowType === 'data' && e.column.dataField === 'attending' && e.event.target.nodeName === 'U') {
      e.component.editRow(e.row.rowIndex);
    }
  },
  onInitNewRow: (e: any) => {
    e.data.category = 1;
    e.component.option('editing.popup.title', 'Adding Attendance');
  },
  onEditingStart: (e: any) => {
    const component = e.component;
    component.beginUpdate();
    if (e.data && typeof e.data === 'object') {
      const name = e.data.attending__attendee__infos__names__original || '';
      component.option(
        'editing.popup.title',
        getEditingEnabled()
          ? `Editing attendance: ${name}`
          : `Read only Info: ${name} (enable editing for modifications)`,
      );
    }
    component.option('columns').forEach((column: any) => {
      component.columnOption(column.dataField, 'allowEditing', getEditingEnabled());
    });
    component.endUpdate();
  },
  onCellPrepared: (e: any) => {
    if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
  },
  onToolbarPreparing: (e: any) => {
    e.toolbarOptions.items.unshift({
      location: 'after',
      widget: 'dxButton',
      options: {
        hint: 'Reset Sort/Group/Columns/Meets/Character/Time settings',
        icon: 'clearsquare',
        onClick: () => {
          if (
            window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets/Character/Time) in this page?')
          ) {
            grid.state(null);
            emit('reset-filters');
          }
        },
      },
    });
  },
};

const hasRegistrant = (row: any): boolean =>
  Boolean(row.attending__attendee__infos__names__original?.includes(' by '));

defineExpose({
  refresh: () => grid?.refresh(),
  setEditing: (enabled: boolean) => {
    if (!grid) return;
    grid.option('editing.allowUpdating', enabled);
    grid.option('editing.allowAdding', enabled);
    grid.option('editing.allowDeleting', enabled);
  },
});
</script>

<template>
  <DxDataGrid id="attendances-datagrid-container" v-bind="gridOptions">
    <template #attendingCell="{ data }">
      <span>
        <a
          title="Click to open a new page of the attendee info"
          target="_blank"
          :href="`/persons/attendee/${data.data.attendee_id}`"
          >(Info)</a
        >{{ ' ' }}<u title="click to see the attendance details" role="button">{{ data.displayValue }}</u
        ><template v-if="hasRegistrant(data.data)"
          >{{ ' ' }}<a
            title="Click to open a new page of the registrant info"
            target="_blank"
            :href="`/persons/attendee/${data.data.registrant_attendee_id}`"
            >(Info)</a
          ></template
        >
      </span>
    </template>
    <template #signatureCell="{ data }">
      <div>
        <img v-if="data.value" :src="data.value" />
      </div>
    </template>
  </DxDataGrid>
</template>
