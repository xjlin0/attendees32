<template>
  <DxDataGrid
    id="rosters-datagrid-container"
    ref="gridRef"
    class="mt-3"
    :data-source="NO_ROWS"
    :columns="initialColumns"
    :summary="NO_SUMMARY"
    :repaint-changes-only="true"
    :show-borders="true"
    :row-alternation-enabled="true"
    :allow-column-resizing="true"
    column-resizing-mode="widget"
    :column-auto-width="true"
    :hover-state-enabled="true"
    :scrolling="SCROLLING"
    no-data-text="No data found. Please select a meet to load."
    :remote-operations="REMOTE_OPERATIONS"
    :paging="PAGING"
    :pager="PAGER"
    :state-storing="stateStoring"
    :export="EXPORT"
    :selection="SELECTION"
    :grouping="GROUPING"
    :group-panel="GROUP_PANEL"
    :search-panel="searchPanel"
    :column-chooser="COLUMN_CHOOSER"
    @initialized="onGridInitialized"
    @exporting="onExporting"
    @option-changed="onOptionChanged"
    @toolbar-preparing="onToolbarPreparing"
    @content-ready="renderFooter"
  >
    <template #attendeeCell="{ data: cell }">
      <AttendeeCell
        :row="cell.data"
        :revision="revisionOf(cell.data)"
        :show-photos="!!filterData.showPhotos"
        :show-siblings="!!filterData.showSiblings"
        @open="(row) => emit('open-enrollment', row)"
        @search="searchByText"
      />
    </template>
    <template #gradeCell="{ data: cell }">
      <GradeCell
        :row="cell.data"
        :revision="revisionOf(cell.data)"
        :editable="endpoints.userCanWrite"
        :grade-choices="inline.gradeChoices"
        :save-grade="saveGrade"
      />
    </template>
    <template #teamCell="{ data: cell }">
      <MeetFieldCell
        field="team"
        :row="cell.data"
        :revision="revisionOf(cell.data)"
        :multi-meet="isMultiMeet()"
        :editable="endpoints.userCanWrite"
        :load-choices="inline.choicesForMeet"
        :save-field="saveMeetField"
      />
    </template>
    <template #characterCell="{ data: cell }">
      <MeetFieldCell
        field="character"
        :row="cell.data"
        :revision="revisionOf(cell.data)"
        :multi-meet="isMultiMeet()"
        :editable="endpoints.userCanWrite"
        :load-choices="inline.choicesForMeet"
        :save-field="saveMeetField"
      />
    </template>
    <template #totalCell="{ data: cell }">
      <span :data-revision="revisionOf(cell.data)"><span :key="cell.data.total_attendances">{{ cell.data.total_attendances }}</span></span>
    </template>
    <template #gatheringHeader="{ data: header }">
      <GatheringHeader
        :gathering="headerGathering(header.column)"
        :col-id="header.column.name"
        :multi-meet="isMultiMeet()"
        @highlight="highlight(header.column, headerGathering(header.column))"
      />
    </template>
    <template #attendanceCell="{ data: cell }">
      <AttendanceCell
        :row="cell.data"
        :revision="revisionOf(cell.data)"
        :gathering="cellGathering(cell.column)"
        @highlight="highlight(cell.column, cellGathering(cell.column))"
        @toggle="toggle(cell)"
        @check-out="checkOut(cell)"
      />
    </template>
  </DxDataGrid>
  <ColumnHighlight ref="columnHighlight" />
  <NewcomerFooter ref="footer" @dismiss="clearLastNewcomer" @locate="locateAttendeeInGrid" />
</template>

<script setup lang="ts">
import { exportSelectionAsHeld } from '../../shared/occasionUi';
/**
 * The rosters DataGrid: attendees down, gatherings across. Static options are props; the gathering
 * columns, their footer and the remote data source are built from each load and set on the instance in
 * one update. Cells are the Vue components in ./cells.
 */
import { nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import CustomStore from 'devextreme/data/custom_store';
import notify from 'devextreme/ui/notify';
import { exportDataGrid } from 'devextreme/excel_exporter';
import AttendanceCell from './cells/AttendanceCell.vue';
import AttendeeCell from './cells/AttendeeCell.vue';
import GatheringHeader from './cells/GatheringHeader.vue';
import GradeCell from './cells/GradeCell.vue';
import MeetFieldCell from './cells/MeetFieldCell.vue';
import ColumnHighlight from './ColumnHighlight.vue';
import NewcomerFooter from './NewcomerFooter.vue';
import { Endpoints, FilterState, Gathering } from '../types';
import { unproxyTemplateBus } from '../composables/unproxyTemplateBus';
import { SignatureRequest, useAttendanceLogic } from '../composables/useAttendanceLogic';
import { AttendingMeetField, Choice, useInlineEdits } from '../composables/useInlineEdits';
import {
  FIXED_PREFIX_COUNT,
  TOTAL_EXTRA_COLUMNS,
  attendeeDefaultWidth,
  columnCaption,
  dummyColumn,
  exportCellValue,
  fixedColumns,
  gatheringColumn,
  gatheringColumnWidth,
  isMobileViewport,
  keepColumnState,
  summaryOptions,
} from '../composables/gridColumns';
import { hasKidMeet, isValidDate } from '../composables/rosterFilter';
import {
  WARNING_NOTIFY_TIME,
  gatheringsRegistry,
  getColumnIdentifier,
  getUserGradeVisiblePreference,
  isProgrammaticGradeChange,
  meetsInfoMap,
  meetsMap,
  registerGathering,
  resolveGradeVisible,
  setIsProgrammaticGradeChange,
  setUserGradeVisiblePreference,
} from '../composables/useLookups';

const props = defineProps<{ endpoints: Endpoints; filterData: FilterState }>();
const emit = defineEmits<{
  (e: 'open-enrollment', row: any): void;
  (e: 'signature', request: SignatureRequest): void;
  (e: 'reset-filters'): void;
}>();

const utilities = () => (window as any).Attendees.utilities;

const gridRef = ref<any>(null);
const grid = () => gridRef.value?.instance;
const columnHighlight = ref<InstanceType<typeof ColumnHighlight> | null>(null);
const footer = ref<InstanceType<typeof NewcomerFooter> | null>(null);

// ---- rows ----------------------------------------------------------------------------------------
// Row objects come from the server and stay plain; bumping a row's revision re-renders its cells.
const revisions = reactive(new Map<number | string, number>());
const revisionOf = (row: any): number => revisions.get(row?.attendee_id) || 0;
const rowChanged = (row: any) => revisions.set(row.attendee_id, revisionOf(row) + 1);

const isMultiMeet = () => (props.filterData.meets?.length || 0) > 1;

const attendance = useAttendanceLogic(props.endpoints, {
  grid,
  rowChanged,
  openSignature: (request) => emit('signature', request),
});
const inline = useInlineEdits(props.endpoints);

const saveGrade = async (row: any, value: any) => {
  if (await inline.saveGrade(row, value)) rowChanged(row);
};
const saveMeetField = async (row: any, am: any, field: AttendingMeetField, value: any, choices: Choice[]) => {
  if (await inline.saveAttendingMeetField(row, am, field, value, choices)) rowChanged(row);
};

// ---- gathering columns ---------------------------------------------------------------------------
const headerGathering = (column: any): Gathering | null =>
  (column.name && gatheringsRegistry.get(column.name))
  || (column.gatheringMeta?.id && gatheringsRegistry.get(String(column.gatheringMeta.id)))
  || column.gatheringMeta
  || null;

const cellGathering = (column: any): Gathering | null => {
  const meta = column.gatheringMeta;
  const meetStart = meta?.meet_id && meta?.start ? `${meta.meet_id}_${meta.start}` : '';
  return gatheringsRegistry.get(column.name) || (meetStart && gatheringsRegistry.get(meetStart)) || meta || null;
};

const highlight = (column: any, gathering: Gathering | null) => columnHighlight.value?.highlight(column.colIndex, gathering);
const clearColumnHighlight = () => columnHighlight.value?.clear();
const getHighlightedGathering = () => columnHighlight.value?.current() || null;

const highlightGatheringColumn = (gatheringId: any) => {
  if (!gatheringId || !grid()) return;
  const column = (grid().option('columns') || []).find((c: any) => c.gatheringMeta && String(c.gatheringMeta.id) === String(gatheringId));
  if (column && column.colIndex !== undefined) highlight(column, column.gatheringMeta);
};

const toggle = (cell: any) => {
  const gathering = cellGathering(cell.column) as Gathering;
  highlight(cell.column, gathering);
  attendance.toggleAttendance(cell.data, gathering, cell.column.name, cell.column.colIndex);
};

const checkOut = (cell: any) => {
  const gathering = cellGathering(cell.column) as Gathering;
  highlight(cell.column, gathering);
  attendance.markOut(cell.data, gathering);
};

// ---- newcomer ------------------------------------------------------------------------------------
let lastNewcomer: any = null;

const renderFooter = () => footer.value?.render(grid()?.element(), lastNewcomer);

const setLastNewcomer = (info: any) => {
  lastNewcomer = info;
  renderFooter();
};

const clearLastNewcomer = () => setLastNewcomer(null);

const searchByText = (text: string) => grid()?.searchByText(text);

/** Selects, scrolls to and flashes the row(s), if they are on the page. */
const flashRows = async (keys: any[], rowIndex: () => number) => {
  try {
    await grid().selectRows(keys, false);
    const index = rowIndex();
    if (index < 0) return;
    const rowElement = grid().getRowElement(index);
    const element = rowElement && (rowElement[0] || rowElement);
    if (element) {
      element.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      element.classList.add('roster-row-newly-added');
      setTimeout(() => element.classList.remove('roster-row-newly-added'), 3500);
    }
  } catch (e) {
    console.warn('Error applying row selection:', e);
  }
};

const locateAttendeeInGrid = async (newcomer: any) => {
  if (!grid() || !newcomer) return;
  const warn = (message: string) => notify({ message, type: 'warning', displayTime: 3500 });
  if (!props.filterData.meets?.length) {
    warn('Please select a meet first to locate attendee in roster.');
    return;
  }
  if (newcomer.meetSlug && !props.filterData.meets.includes(newcomer.meetSlug)) {
    warn(`Cannot locate attendee because "${newcomer.meetName || newcomer.meetSlug}" is not selected in the filter.`);
    return;
  }
  const rawId = newcomer.attendee_id ?? newcomer.id ?? newcomer.attending_id;
  const numId = Number(rawId);
  const targetId = !isNaN(numId) ? numId : rawId;
  const name = newcomer.name || `${newcomer.first_name || ''} ${newcomer.last_name || ''}`.trim() || 'Attendee';

  const rowIndex = (): number => {
    let index = grid().getRowIndexByKey(targetId);
    if (index < 0 && typeof targetId === 'number') index = grid().getRowIndexByKey(String(targetId));
    return index;
  };
  const keys = typeof targetId === 'number' ? [targetId, String(targetId)] : [targetId];

  if (rowIndex() >= 0) {
    flashRows(keys, rowIndex);
    notify(`Located: ${name}`, 'success', 2000);
    return;
  }

  // not on this page: search for the name, then select
  const onContentReady = () => {
    grid().off('contentReady', onContentReady);
    setTimeout(() => flashRows(keys, rowIndex), 100);
  };
  grid().on('contentReady', onContentReady);
  grid().searchByText(name);
  notify(`Filtered roster for: ${name}`, 'info', 2500);
};

// ---- loading -------------------------------------------------------------------------------------
const hasFilter = () =>
  !!props.filterData.meets?.length && isValidDate(props.filterData.startDate) && isValidDate(props.filterData.endDate);

const caption = (gathering: any) => columnCaption(gathering, isMultiMeet(), meetsInfoMap);

/** Rebuilds the columns when the gatherings (or grade visibility) changed, else refreshes them. */
const updateGridColumns = (serverColumns: any[], rows: any[] = []) => {
  const g = grid();
  if (!g) return;
  const current = g.option('columns');
  const gradeVisible = resolveGradeVisible(props.filterData.meets);

  let changed = g.columnOption('grade', 'visible') !== gradeVisible
    || !current
    || current.length !== serverColumns.length + TOTAL_EXTRA_COLUMNS;
  for (let i = 0; !changed && i < serverColumns.length; i++) {
    const column = current[i + FIXED_PREFIX_COUNT];
    const gathering = registerGathering(serverColumns[i]);
    changed = column.name !== getColumnIdentifier(gathering) || column.caption !== caption(gathering);
  }

  if (!changed) {
    if (!serverColumns.length) return;
    serverColumns.forEach((serverColumn) => {
      const gathering = registerGathering(serverColumn) as Gathering;
      const colId = getColumnIdentifier(gathering);
      const width = gatheringColumnWidth(rows, gathering.id);
      const currentWidth = g.columnOption(colId, 'width');
      if (currentWidth && currentWidth !== width) {
        g.columnOption(colId, 'width', width);
        g.columnOption(colId, 'minWidth', width);
      }
      g.columnOption(colId, 'gatheringMeta', gathering);
    });
    g.repaint();
    return;
  }

  clearColumnHighlight();
  const context = { isMobile: isMobileViewport(), showPhotos: props.filterData.showPhotos, gradeVisible };
  const gatherings = serverColumns.map((c) => registerGathering(c) as Gathering);
  const columns = keepColumnState(
    [
      ...fixedColumns(context),
      ...gatherings.map((gathering, index) =>
        gatheringColumn(gathering, index, gatheringColumnWidth(rows, gathering.id), caption(gathering))),
      dummyColumn(),
    ],
    (field, option) => g.columnOption(field, option),
    context,
  );
  g.option('columns', columns);
  g.option('summary', summaryOptions(gatherings, gatheringsRegistry));
};

const rosterParams = (skip: number, take: number) => {
  const params = new URLSearchParams();
  props.filterData.meets.forEach((meet) => params.append('meets[]', meet));
  if (isValidDate(props.filterData.startDate)) params.set('start', new Date(props.filterData.startDate as Date).toISOString());
  if (isValidDate(props.filterData.endDate)) params.set('finish', new Date(props.filterData.endDate as Date).toISOString());
  params.set('skip', String(skip));
  params.set('take', String(take));
  return params;
};

const fetchRosters = async (params: URLSearchParams) => {
  const response = await fetch(`${props.endpoints.rosters}?${params.toString()}`);
  if (!response.ok) throw new Error('Network response was not ok');
  return response.json();
};

const setGradeVisible = (visible: boolean) => {
  setIsProgrammaticGradeChange(true);
  try {
    grid().columnOption('grade', 'visible', visible);
  } finally {
    setIsProgrammaticGradeChange(false);
  }
};

/**
 * Loads the gatherings and the first page of attendees for the filter, then selects the given
 * attendee(s) and highlights the given gathering.
 */
const loadData = (targetAttendeeId?: any, targetGatheringId?: any): Promise<void> => new Promise<void>((resolve) => {
  const g = grid();
  if (!hasFilter()) {
    gatheringsRegistry.clear();
    updateGridColumns([], []);
    g?.option('dataSource', []);
    resolve();
    return;
  }
  if (!g) {
    resolve();
    return;
  }

  (async () => {
    try {
      g.beginCustomLoading();
      const savedState = JSON.parse(window.sessionStorage.getItem(utilities().datagridStorageKeys.rostersListView) || '{}');
      const pageSize: number = typeof savedState?.pageSize === 'number' ? savedState.pageSize : g.pageSize();

      const initial = await fetchRosters(rosterParams(0, pageSize || 40));
      let preloaded: any = initial;
      let loaded = false;

      const store = new CustomStore({
        key: 'attendee_id',
        load: async (options: any) => {
          try {
            if (!hasFilter()) return { data: [], totalCount: 0 };

            // the first page was fetched along with the columns: use it instead of asking twice
            const isFirstPage = !options.skip && !options.sort && !options.searchValue && !options.filter
              && (!options.group || options.group.length === 0);
            if (preloaded && isFirstPage) {
              const cached = preloaded;
              preloaded = null;
              const rows = cached.data || cached.rows || [];
              const take = options.take || pageSize || 40;
              loaded = true;
              return { data: rows.length > take ? rows.slice(0, take) : rows, totalCount: cached.totalCount };
            }

            const params = rosterParams(options.skip || 0, options.take || pageSize || 40);
            if (options.requireTotalCount !== undefined) params.set('requireTotalCount', options.requireTotalCount);
            if (options.requireGroupCount !== undefined) params.set('requireGroupCount', options.requireGroupCount);
            if (options.sort) params.set('sort', JSON.stringify(options.sort));
            if (options.group) params.set('group', JSON.stringify(options.group));
            if (options.searchValue) params.set('searchValue', options.searchValue);
            if (options.filter) params.set('filter', JSON.stringify(options.filter));
            const page = await fetchRosters(params);
            loaded = true;
            return { data: page.data || page.rows, totalCount: page.totalCount, groupCount: page.groupCount };
          } catch (error: any) {
            notify(`Error loading rosters: ${error.message}`, 'error', WARNING_NOTIFY_TIME);
            console.error(error);
            throw error;
          }
        },
      });

      // a newcomer off the current page is not paged to: the footer pill shows it
      const showTarget = async () => {
        const ids = (Array.isArray(targetAttendeeId) ? targetAttendeeId : [targetAttendeeId])
          .filter(Boolean)
          .map((id) => String(id));
        if (!ids.length) return;
        if (g.option('searchPanel.text')) g.searchByText('');
        if (g.getRowIndexByKey(ids[0]) >= 0) await flashRows(ids, () => g.getRowIndexByKey(ids[0]));
      };
      const finish = async () => {
        if (targetAttendeeId) await showTarget();
        if (targetGatheringId) highlightGatheringColumn(targetGatheringId);
        renderFooter();
        resolve();
      };

      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      const onContentReady = async () => {
        if (!loaded) return;
        if (safetyTimer) clearTimeout(safetyTimer);
        g.off('contentReady', onContentReady);
        await finish();
      };
      safetyTimer = setTimeout(async () => {
        g.off('contentReady', onContentReady);
        await finish();
      }, 1000);
      g.on('contentReady', onContentReady);

      g.beginUpdate();
      gatheringsRegistry.clear();
      updateGridColumns(initial.columns, initial.data || initial.rows || []);
      const teamWidth = g.columnOption('team__display_name', 'width');
      if (teamWidth && teamWidth > 100) g.columnOption('team__display_name', 'width', 80);
      const gradeVisible = resolveGradeVisible(props.filterData.meets);
      if (g.columnOption('grade', 'visible') !== gradeVisible) setGradeVisible(gradeVisible);
      g.option('dataSource', store);
      g.endUpdate();

      const pageIndex = typeof savedState?.pageIndex === 'number' ? savedState.pageIndex : 0;
      if (pageIndex > 0 && g.pageIndex() !== pageIndex) g.pageIndex(pageIndex);
    } catch (error: any) {
      notify(`Error loading rosters: ${error.message}`, 'error', WARNING_NOTIFY_TIME);
      console.error(error);
      resolve();
    } finally {
      g.endCustomLoading();
    }
  })();
});

// ---- filter changes ------------------------------------------------------------------------------
const onMeetsChanged = (selected: string[]) => {
  if (!selected.length || (lastNewcomer?.meetSlug && !selected.includes(lastNewcomer.meetSlug))) {
    clearLastNewcomer();
  }
  if (getUserGradeVisiblePreference() === null && grid()) {
    setGradeVisible(hasKidMeet(selected, meetsMap));
  }
};

const repaint = () => grid()?.repaint();

/** Grid part of "reset all settings", after the filter was reset. */
const reset = () => {
  clearLastNewcomer();
  gatheringsRegistry.clear();
  setUserGradeVisiblePreference(null);
  if (!grid()) return;
  setGradeVisible(false);
  grid().clearGrouping();
  grid().clearSorting();
  grid().option('dataSource', []);
};

// ---- static options and grid events --------------------------------------------------------------
const NO_ROWS: any[] = [];
const NO_SUMMARY = { totalItems: [] };
const initialColumns = fixedColumns({
  isMobile: isMobileViewport(),
  showPhotos: props.filterData.showPhotos,
  gradeVisible: resolveGradeVisible(props.filterData.meets),
});
const SCROLLING = {
  mode: 'standard' as const,
  useNative: 'auto' as any,
  scrollByContent: true,
  scrollByThumb: true,
  showScrollbar: 'always' as const,
};
const REMOTE_OPERATIONS = { paging: true, groupPaging: true };
const PAGING = { enabled: true, pageSize: 40 };
const PAGER = {
  visible: true,
  showPageSizeSelector: true,
  allowedPageSizes: [10, 20, 40, 100, 9999],
  showInfo: true,
  showNavigationButtons: true,
};
const stateStoring = {
  enabled: true,
  type: 'sessionStorage' as const,
  storageKey: utilities().datagridStorageKeys.rostersListView,
};
// Export the selected rows as the grid holds them: asked by id, this endpoint's answer leaves them out.
const onGridInitialized = (e: any) => exportSelectionAsHeld(e.component);
const EXPORT = {
  enabled: true,
  allowExportSelectedData: true, // needs selection mode
  texts: {
    exportAll: 'Export data only on viewed pages',
    exportSelectedRows: 'Export selected rows on viewed pages',
    exportTo: 'Export data on viewed pages',
  },
};
const SELECTION = { mode: 'multiple' as const, showCheckBoxesMode: 'onLongTap' as const };
const GROUPING = { autoExpandAll: true };
const GROUP_PANEL = { visible: true };
const searchPanel = {
  visible: true,
  width: isMobileViewport() ? 180 : 250,
  placeholder: 'Search name, contacts, team, character...',
};
const COLUMN_CHOOSER = { enabled: true, mode: 'select' as const };

const onExporting = async (e: any) => {
  e.cancel = true;
  let ExcelJS: any;
  let saveAs: any;
  try {
    const [excel, saver] = await Promise.all([import('exceljs'), import('file-saver')]);
    ExcelJS = (excel as any).default || excel;
    saveAs = (saver as any).saveAs || (saver as any).default?.saveAs || (saver as any).default;
  } catch (err) {
    console.error('Failed to dynamically load ExcelJS or FileSaver:', err);
    notify('ExcelJS library is not loaded', 'error', WARNING_NOTIFY_TIME);
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Rosters');
  try {
    await exportDataGrid({
      component: e.component,
      worksheet,
      selectedRowsOnly: e.selectedRowsOnly,
      autoFilterEnabled: true,
      customizeCell: ({ gridCell, excelCell }: any) => {
        const column = gridCell?.column;
        const meta = column?.gatheringMeta ? cellGathering(column) : null;
        const value = exportCellValue(gridCell, meta, isMultiMeet());
        if (value !== undefined) excelCell.value = value;
      },
    });
    const buffer = await workbook.xlsx.writeBuffer();
    const brand = document.querySelector('a.navbar-brand') as HTMLElement | null;
    const fileName = `${brand ? brand.innerText.trim() : 'Rosters'}_${new Date().toLocaleDateString('sv-SE')}.xlsx`;
    saveAs(new Blob([buffer], { type: 'application/octet-stream' }), fileName);
  } catch (err: any) {
    console.error('Error exporting datagrid:', err);
    notify('Export failed: ' + err.message, 'error', WARNING_NOTIFY_TIME);
  }
};

const onOptionChanged = (e: any) => {
  if (e.name !== 'columns' || typeof e.fullName !== 'string' || !e.fullName.endsWith('.visible')) return;
  if (isProgrammaticGradeChange) return;
  const match = e.fullName.match(/columns\[(\d+)\]\.visible/);
  let field: string | undefined;
  if (match) {
    const index = parseInt(match[1], 10);
    field = (e.component.columnOption(index) || e.component.option('columns')?.[index])?.dataField;
  } else {
    field = e.fullName.slice(0, -8).replace(/^columns\./, '');
  }
  if (field === 'grade') setUserGradeVisiblePreference(Boolean(e.value));
};

const resetAllSettings = () => {
  if (!window.confirm('Are you sure to reset all settings (Sort/Group/Columns/Meets/Time) in this page?')) return;
  window.sessionStorage.removeItem(utilities().datagridStorageKeys.rostersListViewOpts);
  window.sessionStorage.removeItem(utilities().datagridStorageKeys.rostersListView);
  setUserGradeVisiblePreference(null);
  clearLastNewcomer();
  gatheringsRegistry.clear();
  updateGridColumns([], []);
  grid().clearGrouping();
  grid().clearSorting();
  grid().state(null);
  emit('reset-filters');
};

const onToolbarPreparing = (e: any) => {
  e.toolbarOptions.items.unshift({
    location: 'after',
    widget: 'dxButton',
    options: {
      hint: 'Reset Sort/Group/Columns/Meets settings',
      icon: 'clearsquare',
      onClick: resetAllSettings,
    },
  });
};

// ---- window events -------------------------------------------------------------------------------
/** Fixed columns and the attendee width follow the mobile breakpoint. */
const applyResponsiveLayout = () => {
  const g = grid();
  if (!g) return;
  const isMobile = isMobileViewport();
  g.beginUpdate();
  ['grade', 'team__display_name', 'character__display_name', 'total_attendances'].forEach((field) => {
    if (g.columnOption(field) !== undefined) g.columnOption(field, 'fixed', !isMobile);
  });
  const width = g.columnOption('attendee_name', 'width');
  if (isMobile && (!width || width > 180)) {
    g.columnOption('attendee_name', 'width', attendeeDefaultWidth(true, props.filterData.showPhotos));
  } else if (!isMobile && width && width <= 140) {
    g.columnOption('attendee_name', 'width', 220);
  }
  g.option('searchPanel.width', isMobile ? 180 : 250);
  g.endUpdate();
};

let wasMobile = isMobileViewport();
let resizeTimer: ReturnType<typeof setTimeout> | null = null;
const onResize = () => {
  const isMobile = isMobileViewport();
  if (isMobile === wasMobile) return;
  wasMobile = isMobile;
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(applyResponsiveLayout, 150);
};

onMounted(async () => {
  unproxyTemplateBus(gridRef.value);
  window.addEventListener('resize', onResize);
  await nextTick();
  renderFooter();
});
onBeforeUnmount(() => window.removeEventListener('resize', onResize));

/** Re-renders one attendee's row after it was changed elsewhere (enrollment dialog). */
const refreshRow = (row: any) => {
  rowChanged(row);
  const index = grid()?.getRowIndexByKey(row.attendee_id);
  if (index >= 0) grid().repaintRows([index]);
};

defineExpose({
  getInstance: grid,
  loadData,
  repaint,
  reset,
  onMeetsChanged,
  refreshRow,
  searchByText,
  getHighlightedGathering,
  highlightGatheringColumn,
  setLastNewcomer,
  locateAttendeeInGrid,
});
</script>
