<script setup lang="ts">
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { request } from '../../shared/http';
import { datagridStorageKeys, getEditingEnabled } from '../../shared/utilities';
import { defaultFinish, responseText, type Meet } from '../../shared/occasionLogic';
import { centeredNotify, exportGridToExcel, exportSelectionAsHeld } from '../../shared/occasionUi';
import { createGatheringStores, type GatheringEndpoints, type GridFilters } from '../composables/gatheringStores';

const props = defineProps<{
  endpoints: GatheringEndpoints;
  filters: GridFilters & { meetById: (id: number) => Meet | undefined; meetBySlug: (slug: string) => Meet | undefined };
}>();

const emit = defineEmits<{ 'reset-filters': [] }>();

let grid: any = null;
/** The gathering shown in the popup; null while adding one. */
let editingGathering: any = null;

const stores = createGatheringStores(props.endpoints, props.filters, () => grid);

const upsertAttendances = async (button: any) => {
  const gathering = editingGathering;
  if (!getEditingEnabled() || !gathering || !gathering.id) return;
  const label = gathering.gathering_label || gathering.display_name || `Gathering #${gathering.id}`;
  if (!window.confirm(`Are you sure to upsert all attendances for "${label}"?`)) return;
  button.option('disabled', true);
  try {
    const result: any = await request(`${props.endpoints.gatherings}${gathering.id}/generate_attendances/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
    centeredNotify(
      `Processed attendances: ${result.number_created || 0} created, ${result.existing_count || 0} already existed.`,
      'success',
      3500,
    );
  } catch (error: any) {
    centeredNotify(
      'Upsert attendances failed: ' + (error?.body?.detail || responseText(error) || 'Unknown error'),
      'error',
      5000,
    );
  } finally {
    button.option('disabled', !getEditingEnabled());
  }
};

/** Add "Upsert Attendances" left of Save, and show Save only while editing is enabled. */
const configurePopupToolbar = (popup: any) => {
  const enabled = getEditingEnabled();
  const upsert = {
    name: 'upsertAttendances',
    toolbar: 'bottom',
    location: 'after',
    widget: 'dxButton',
    visible: Boolean(editingGathering && editingGathering.id),
    options: {
      text: 'Upsert Attendances',
      type: 'default',
      stylingMode: 'contained',
      disabled: !enabled,
      hint: enabled
        ? 'Upsert attendances for all active attendees of this gathering'
        : 'Enable Editing mode to upsert attendances',
      elementAttr: { class: 'upsert-attendances-btn' },
      onClick: (e: any) => upsertAttendances(e.component),
    },
  };
  const items = (popup.option('toolbarItems') || []).filter((item: any) => item?.name !== upsert.name);
  const saveIndex = items.findIndex((item: any) => item?.options?.text === 'Save');
  if (saveIndex >= 0) {
    items[saveIndex] = { ...items[saveIndex], visible: enabled };
    items.splice(saveIndex, 0, upsert);
  } else {
    items.unshift(upsert);
  }
  popup.option('toolbarItems', items);
};

const dateTimeEditor = {
  type: 'datetime',
  placeholder: 'Click calendar to select date/time ⇨ ',
  dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss',
};

const columns = [
  {
    dataField: 'meet',
    width: '10%',
    validationRules: [{ type: 'required' }],
    editorOptions: { placeholder: 'Example: "The Rock"' },
    lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: { store: stores.meets } },
  },
  {
    dataField: 'display_name',
    width: '30%',
    validationRules: [{ type: 'stringLength', max: 254 }],
    editorOptions: { placeholder: 'Example: "The Rock - 12/25/2022"' },
    cellTemplate: 'displayNameCell',
  },
  { dataField: 'site', allowGrouping: false, width: '30%', readOnly: true, caption: 'Location' },
  {
    dataField: 'start',
    width: '30%',
    validationRules: [{ type: 'required' }],
    dataType: 'datetime',
    format: 'longDateLongTime',
    // Set the end from the length of the chosen meet's first schedule rule.
    setCellValue: (newData: any, value: any, currentData: any) => {
      if (value && currentData.meet) {
        newData.start = value;
        const meet = props.filters.meetById(currentData.meet);
        if (meet) newData.finish = defaultFinish(value, meet);
      }
    },
    editorOptions: dateTimeEditor,
  },
  {
    dataField: 'finish',
    visible: false,
    caption: 'End',
    validationRules: [{ type: 'required' }],
    dataType: 'datetime',
    format: 'longDateLongTime',
    editorOptions: dateTimeEditor,
  },
  {
    dataField: 'site_type',
    visible: false,
    caption: 'Location type',
    validationRules: [{ type: 'required' }],
    editorOptions: { placeholder: 'Example: "room"' },
    setCellValue: (rowData: any, value: any) => {
      rowData.site_id = undefined;
      stores.useLocationType(value);
      rowData.site_type = value;
    },
    lookup: {
      hint: 'select a location type',
      valueExpr: 'id',
      displayExpr: (item: any) => item && item.model + ': ' + item.hint,
      dataSource: { store: stores.locationTypes },
    },
  },
  {
    dataField: 'site_id',
    visible: false,
    cssClass: 'pre-popup-site-id',
    caption: 'Location',
    validationRules: [{ type: 'required' }],
    editorOptions: { placeholder: 'Example: "Fellowship F201"' },
    lookup: {
      allowClearing: true,
      hint: 'select a location',
      valueExpr: 'id',
      displayExpr: 'display_name',
      dataSource: { store: stores.locations },
    },
  },
  {
    dataField: 'infos.generate_attendance',
    visible: false,
    allowGrouping: false,
    caption: 'Auto generate attendance?',
    dataType: 'boolean',
    editorType: 'dxCheckBox',
    calculateCellValue: (rowData: any) => !!(rowData.infos && rowData.infos.generate_attendance),
  },
  {
    dataField: 'infos.note',
    width: '10%',
    allowSorting: false,
    allowGrouping: false,
    editorType: 'dxTextArea',
    caption: 'Note',
    dataType: 'string',
    editorOptions: { autoResizeEnabled: true },
  },
];

const gridOptions = {
  dataSource: { store: stores.gatherings },
  columns,
  export: {
    enabled: true,
    allowExportSelectedData: true,
    texts: {
      exportAll: 'Export data only on viewed pages',
      exportSelectedRows: 'Export selected rows on viewed pages',
      exportTo: 'Export data on viewed pages',
    },
  },
  onExporting: exportGridToExcel,
  selection: { mode: 'multiple', showCheckBoxesMode: 'onLongTap' },
  searchPanel: { visible: true, width: 150, placeholder: 'search name or locations ...' },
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
    storageKey: datagridStorageKeys.gatheringsListView,
  },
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
        'Are you sure to delete it and all its attendances? Instead, setting the "finish" date is usually enough!',
    },
    mode: 'popup',
    popup: {
      showTitle: true,
      title: 'gatheringEditingArgs',
      onShowing: (e: any) => configurePopupToolbar(e.component),
    },
    form: {
      colCount: 2,
      items: [
        { dataField: 'meet', helpText: "What's the event?" },
        { dataField: 'display_name', helpText: 'Event name and date' },
        { dataField: 'start', helpText: 'Event start time in browser timezone' },
        { dataField: 'finish', helpText: 'Event end time in browser timezone' },
        { dataField: 'site_type', helpText: 'More specific/smaller place preferred' },
        { dataField: 'site_id', helpText: 'Address search only works with family name' },
        { dataField: 'infos.note', helpText: 'special memo', editorOptions: { autoResizeEnabled: true } },
        { dataField: 'infos.generate_attendance', helpText: 'Need auto generation of attendance?' },
      ],
    },
  },
  onInitialized: (e: any) => {
    grid = e.component;
    exportSelectionAsHeld(grid);
  },
  onCellClick: (e: any) => {
    if (e.rowType === 'data' && e.column.dataField === 'display_name') e.component.editRow(e.row.rowIndex);
  },
  onInitNewRow: (e: any) => {
    editingGathering = null;
    e.component.option('editing.popup.title', 'Adding Gathering');
    const selected = props.filters.meets();
    if (selected.length === 1) e.data.meet = props.filters.meetBySlug(selected[0])?.id;
  },
  onEditingStart: (e: any) => {
    const component = e.component;
    component.beginUpdate();
    editingGathering = e.data && typeof e.data === 'object' ? e.data : null;
    if (editingGathering) {
      stores.useLocationType(e.data.site_type);
      const prefix = getEditingEnabled() ? 'Editing: ' : 'Viewing: ';
      component.option('editing.popup.title', prefix + e.data.gathering_label + '@' + e.data.site);
    }
    component.option('columns').forEach((column: any) => {
      component.columnOption(column.dataField, 'allowEditing', getEditingEnabled());
    });
    component.endUpdate();
  },
  onToolbarPreparing: (e: any) => {
    e.toolbarOptions.items.unshift({
      location: 'after',
      widget: 'dxButton',
      options: {
        hint: 'Clear Sort/Group/Columns/Meets/Character/Time settings',
        icon: 'clearsquare',
        onClick: () => {
          if (
            window.confirm('Are you sure to clear all settings (Sort/Group/Columns/Meets/Character/Time) in this page?')
          ) {
            grid.state(null);
            emit('reset-filters');
          }
        },
      },
    });
  },
};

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
  <DxDataGrid id="gatherings-datagrid-container" v-bind="gridOptions">
    <template #displayNameCell="{ data }">
      <u class="text-info">{{ data.data.display_name }}</u>
    </template>
  </DxDataGrid>
</template>
