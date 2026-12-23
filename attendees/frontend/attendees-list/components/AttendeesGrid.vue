<!--
  The attendees grid. `window.Attendees.dataAttendees` exposes its instance and the join/leave handler to the
  browser suite and the console, as the jQuery page did.
-->
<template>
  <DxDataGrid
    ref="grid"
    class="dataAttendees"
    :data-source="store"
    :columns="columns"
    :sorting="options.sorting"
    :filter-row="options.filterRow"
    :search-panel="options.searchPanel"
    :allow-column-reordering="true"
    :column-auto-width="true"
    :allow-column-resizing="true"
    column-resizing-mode="nextColumn"
    :row-alternation-enabled="true"
    :hover-state-enabled="true"
    :load-panel="options.loadPanel"
    :word-wrap-enabled="false"
    :grouping="options.grouping"
    :column-chooser="options.columnChooser"
    :column-fixing="options.columnFixing"
    :header-filter="options.headerFilter"
    :show-borders="false"
    :export="options.export"
    :selection="options.selection"
    :remote-operations="true"
    :sync-lookup-filter-values="false"
    :paging="options.paging"
    :pager="options.pager"
    :state-storing="stateStoring"
    :on-cell-prepared="onCellPrepared"
    :on-toolbar-preparing="onToolbarPreparing"
    :on-exporting="onExporting"
  >
    <template #fullNameCell="{ data }">
      <a
        class="text-info"
        title="click to see attendee details, click&hold to select multiple"
        :href="attendeeUrn + data.data.id"
      >{{ data.data.infos.names.original }}</a>
    </template>
    <template #divisionCell="{ data }">
      <a class="text-body" title="click to check all attendances" :href="familyAttendancesUrn + data.data.id">{{
        data.displayValue
      }}</a>
    </template>
    <template #meetCell="{ data }">
      <MeetCell
        v-if="hasMeet(data.data, meetsBySlug.get(data.column.dataField))"
        :cell="cells.cellFor(data.data, meetsBySlug.get(data.column.dataField)!)"
        :slug="data.column.dataField"
        :attendee-id="data.data.id"
        :can-toggle="canJoinOrLeave(meetsBySlug.get(data.column.dataField)!)"
        :disabled="data.data.deathday !== null || cells.isPending(data.data, meetsBySlug.get(data.column.dataField)!)"
        @toggle="joinAndLeaveAttendingmeet"
        @preview="emit('preview', $event, data.data.infos.names.original)"
        @pause="cells.pauseOrResume(data.data, meetsBySlug.get(data.column.dataField)!)"
      />
    </template>
    <template #folkCitiesCell="{ data }">
      <template v-for="(place, index) in (data.value || []) as FolkCity[]" :key="index">
        <a
          v-if="seeAllAttendees"
          class="text-body"
          href="#"
          :title="`Click to show neighbors for ${place.address__raw}`"
          :data-place-id="place.places__id"
          @click.prevent="emit('neighbors', place, data.key)"
        >{{ place.locality__name }}</a>
        <a
          v-else
          class="text-body"
          target="_blank"
          :title="`Show map for ${place.address__raw}`"
          :href="mapUrl(place.address__raw || '')"
        >{{ place.locality__name }}</a>
        <template v-if="index < data.value.length - 1">{{ ', ' }}</template>
      </template>
    </template>
    <template #phoneCell="{ data }">
      <template v-for="(phone, index) in contactsMatching(data.data.infos.contacts, /phone/i)" :key="index">
        <span v-if="index > 0">, </span>
        <a class="text-info" title="click to call" :href="`tel:${phone}`">{{ formatPhoneNumber(phone) }}</a>
        <a class="text-success" title="click to send text messages" :href="`sms:${phone}`">(SMS)</a>
      </template>
    </template>
    <template #emailCell="{ data }">
      <template v-for="(email, index) in contactsMatching(data.data.infos.contacts, /email/i)" :key="index">
        <span v-if="index > 0">, </span>
        <a class="text-info" title="click to send email" :href="`mailto:${email}`">{{ email }}</a>
      </template>
    </template>
  </DxDataGrid>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { exportDataGrid } from 'devextreme/excel_exporter';
import { mapUrl } from '../../shared/nearestNeighborsStore';
import { datagridStorageKeys } from '../../shared/utilities';
import { buildColumns } from '../columns';
import { contactsMatching, formatPhoneNumber } from '../contacts';
import { customizeExcelCell } from '../exportSheet';
import { canJoinOrLeave } from '../meetCell';
import { createAttendeesStore, createDivisionsStore } from '../composables/stores';
import { useMeetCells } from '../composables/useMeetCells';
import MeetCell from './MeetCell.vue';
import type { Categories, FolkCity, Meet } from '../types';

const props = defineProps<{
  attendeesEndpoint: string;
  divisionsEndpoint: string;
  defaultAttendingmeetsEndpoint: string;
  attendingmeetsUrl: string;
  attendeeUrn: string;
  familyAttendancesUrn: string;
  seeAllAttendees: boolean;
  categories: Categories;
  /** Every activity the user may see. */
  meets: Meet[];
  /** The ones shown as columns. */
  shownMeets: Meet[];
  /** The selector's value, sent with every load. */
  meetIds: number[];
}>();

const emit = defineEmits<{
  preview: [url: string, fullName: string];
  neighbors: [place: FolkCity, attendeeId: string];
  reset: [];
}>();

const grid = ref<any>(null);
const instance = () => grid.value?.instance;

const meetsBySlug = new Map(props.meets.map((meet) => [meet.slug, meet]));
const meetSlugs = new Set(meetsBySlug.keys());

let loadingExtra = 0;
/** The grid's "Fetching..." panel, for the requests the grid does not make itself. */
function setBusy(busy: boolean) {
  loadingExtra += busy ? 1 : -1;
  if (loadingExtra > 0) instance()?.beginCustomLoading('Fetching...');
  else instance()?.endCustomLoading();
}

const cells = useMeetCells({
  categories: props.categories,
  defaultAttendingmeetsEndpoint: props.defaultAttendingmeetsEndpoint,
  attendingmeetsUrl: props.attendingmeetsUrl,
  findRow: (id) => instance()?.getVisibleRows().find((row: any) => row.rowType === 'data' && row.key === id)?.data,
  findMeet: (slug) => meetsBySlug.get(slug),
  setBusy,
});

const joinAndLeaveAttendingmeet = (event: Event) => cells.joinOrLeave(event.currentTarget as HTMLInputElement);

// Which activities each loaded row was asked for. A new column is shown before its rows arrive, and an empty
// box there would claim that nobody has joined.
const askedFor = new WeakMap<object, number[]>();
const hasMeet = (row: object, meet?: Meet) => Boolean(meet && askedFor.get(row)?.includes(meet.id));

let isExporting = false;
const store = createAttendeesStore(props.attendeesEndpoint, {
  meetIds: () => props.meetIds,
  isExporting: () => isExporting,
  onLoaded: (rows, meetIds) => rows.forEach((row) => askedFor.set(row, meetIds)),
});
const divisions = { store: createDivisionsStore(props.divisionsEndpoint) };
const columns = computed(() => buildColumns(props.shownMeets, divisions));
// New activity columns need rows that carry them. "post": the grid has its new columns by then.
// Changing the activities also ends a search, as it always has (the search text is never saved).
watch(
  () => props.meetIds,
  () => {
    const component = instance();
    if (!component) return;
    component.beginUpdate();
    if (component.option('searchPanel.text')) {
      component.option('searchPanel.text', '');
      component.clearSorting(); // new columns come unsorted; clearing the search would bring the sort back
    }
    component.refresh();
    component.endUpdate();
  },
  { flush: 'post' },
);

// Constants: a new object on re-render would hand the grid "new" options.
const options = {
  sorting: { mode: 'multiple' },
  filterRow: { visible: true },
  searchPanel: { visible: true },
  loadPanel: { message: 'Fetching...', enabled: true },
  grouping: { autoExpandAll: true },
  columnChooser: { enabled: true, mode: 'select' },
  columnFixing: { enabled: true },
  headerFilter: { visible: true },
  export: {
    enabled: true,
    allowExportSelectedData: true,
    texts: {
      exportAll: 'Export all data with current settings to Excel',
      exportSelectedRows: 'Export selected rows to Excel',
      exportTo: 'Export data to Excel',
    },
  },
  selection: { mode: 'multiple', showCheckBoxesMode: 'onLongTap' },
  paging: { pageSize: 10 },
  pager: {
    visible: true,
    showInfo: true,
    showPageSizeSelector: true,
    allowedPageSizes: [10, 25, 100, 9999],
    showNavigationButtons: true,
  },
};

const stateStoring = {
  enabled: true,
  storageKey: datagridStorageKeys.attendeesAttendeesList,
  type: 'custom',
  customLoad: () => JSON.parse(sessionStorage.getItem(datagridStorageKeys.attendeesAttendeesList) as string),
  customSave: (state: any) => {
    if (state && state.searchText) state.searchText = ''; // don't keep what the user searched for
    sessionStorage.setItem(datagridStorageKeys.attendeesAttendeesList, JSON.stringify(state));
  },
};

function onCellPrepared(e: any) {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
}

function onToolbarPreparing(e: any) {
  e.toolbarOptions.items.unshift({
    location: 'after',
    widget: 'dxButton',
    options: {
      hint: 'Reset Sort/Columns/Meets settings',
      icon: 'clearsquare',
      onClick() {
        if (confirm('Are you sure to reset all settings (Sort/Columns/Meets) in this page?')) {
          const component = instance();
          // The page, page size and selected rows are not among the settings being reset; 23.2's state(null)
          // drops them too, so they are handed back as the whole of the new state.
          component.state({
            pageSize: component.pageSize(),
            pageIndex: component.pageIndex(),
            selectedRowKeys: component.getSelectedRowKeys(),
          });
          sessionStorage.removeItem(datagridStorageKeys.attendeeListViewOpts);
          emit('reset');
        }
      },
    },
  });
}

async function onExporting(e: any) {
  e.cancel = true; // the file is written here
  const { component, selectedRowsOnly } = e;
  isExporting = true;
  try {
    const [excel, fileSaver] = await Promise.all([import('exceljs'), import('file-saver')]);
    const ExcelJS: any = (excel as any).default || excel;
    const saveAs = (fileSaver as any).saveAs || (fileSaver as any).default;
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Attendee List');
    worksheet.columns = Array.from({ length: component.getVisibleColumns().length }, () => ({ width: 30 }));
    const context = {
      meetSlugs,
      pausedCategory: props.categories.paused,
      attendeeBaseUrl: window.location.href.slice(0, -2) + '/', // ".../persons/attendees/" -> ".../persons/attendee/"
    };

    await exportDataGrid({
      component,
      worksheet,
      selectedRowsOnly,
      keepColumnWidths: false,
      topLeftCell: { row: 2, column: 1 },
      customizeCell: (cell: any) => customizeExcelCell(cell, context),
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const brand = document.querySelector<HTMLElement>('a.navbar-brand')?.innerText;
    saveAs(
      new Blob([buffer], { type: 'application/octet-stream' }),
      `${brand}_${new Date().toLocaleDateString('sv-SE')}.xlsx`,
    );
  } finally {
    isExporting = false; // https://supportcenter.devexpress.com/ticket/details/t1209599
  }
}

onMounted(() => {
  const attendees = ((window as any).Attendees ||= {});
  attendees.dataAttendees = {
    get attendeeDatagrid() {
      return instance();
    },
    joinAndLeaveAttendingmeet,
  };
});
onBeforeUnmount(() => delete (window as any).Attendees?.dataAttendees);

defineExpose({ setBusy });
</script>
