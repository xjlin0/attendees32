/**
 * Pure column, summary and export rules of the rosters grid. The cell and header templates are named
 * here and filled by the slots of RostersGrid.vue.
 */
import { Gathering } from '../types';
import { isCheckedIn, isCheckedOut } from './attendance';
import { formatAttendanceDisplay, getColumnIdentifier } from './useLookups';

export const MOBILE_BREAKPOINT = 768;

export const isMobileViewport = (width: number = window.innerWidth): boolean => width < MOBILE_BREAKPOINT;

export const attendeeDefaultWidth = (isMobile: boolean, showPhotos?: boolean): number => {
  if (isMobile) return showPhotos ? 165 : 130;
  return 220;
};

export const formatColumnTime = (dateString?: string | null): string => {
  if (!dateString) return '';
  const d = new Date(dateString);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
};

export const gatheringMeetName = (gathering: any, meetNames: Map<string | number, any>): string =>
  (gathering && gathering.meet_display_name)
  || (gathering && gathering.meet_id && meetNames.get(gathering.meet_id))
  || (gathering && gathering.meet_id && meetNames.get(String(gathering.meet_id)))
  || '';

/** With several meets selected the caption also names the meet, on its own line. */
export const columnCaption = (gathering: any, isMultiMeet: boolean, meetNames: Map<string | number, any>): string => {
  const time = formatColumnTime(gathering.start);
  if (isMultiMeet) {
    const meetName = gatheringMeetName(gathering, meetNames);
    if (meetName) return `${meetName}\n${time}`;
  }
  return time;
};

export const hasCheckedInRow = (rows: any[], gatheringId: any): boolean =>
  !!gatheringId && !!rows && rows.some((row) => isCheckedIn(row, gatheringId));

/** A gathering column is wider while somebody is checked in, for the "Checked Out" button. */
export const gatheringColumnWidth = (rows: any[], gatheringId: any): number => (hasCheckedInRow(rows, gatheringId) ? 150 : 100);

/** Columns before the gathering ones: attendee, grade, team, character, contacts, attendances. */
export const FIXED_PREFIX_COUNT = 6;
/** ... plus the dummy column after them. */
export const TOTAL_EXTRA_COLUMNS = FIXED_PREFIX_COUNT + 1;

export interface ColumnContext {
  isMobile: boolean;
  showPhotos?: boolean;
  gradeVisible: boolean;
}

export const fixedColumns = ({ isMobile, showPhotos, gradeVisible }: ColumnContext): any[] => [
  {
    dataField: 'attendee_name',
    caption: 'Attendee',
    fixed: true,
    fixedPosition: 'left',
    width: attendeeDefaultWidth(isMobile, showPhotos),
    minWidth: 90,
    cellTemplate: 'attendeeCell',
    allowSorting: true,
    allowHiding: false,
  },
  {
    dataField: 'grade',
    caption: 'Grade',
    visible: gradeVisible,
    allowHiding: true,
    fixed: !isMobile,
    fixedPosition: 'left',
    width: 85,
    cellTemplate: 'gradeCell',
    allowSorting: true,
  },
  {
    dataField: 'team__display_name',
    caption: 'Team',
    fixed: !isMobile,
    fixedPosition: 'left',
    width: 80,
    cellTemplate: 'teamCell',
    allowSorting: true,
    allowHiding: true,
  },
  {
    dataField: 'character__display_name',
    caption: 'Character',
    visible: false,
    allowHiding: true,
    fixed: !isMobile,
    fixedPosition: 'left',
    width: 140,
    cellTemplate: 'characterCell',
    allowSorting: true,
  },
  {
    dataField: 'contacts',
    caption: 'Contacts',
    visible: false,
    allowHiding: true,
    allowSorting: false,
    width: 180,
  },
  {
    dataField: 'total_attendances',
    caption: 'Attendances',
    fixed: !isMobile,
    fixedPosition: 'left',
    width: 100,
    alignment: 'center',
    cellTemplate: 'totalCell',
    allowSorting: true,
    allowHiding: true,
  },
];

export const gatheringColumn = (gathering: Gathering, index: number, width: number, caption: string) => ({
  name: getColumnIdentifier(gathering),
  colIndex: index,
  caption,
  alignment: 'center',
  width,
  minWidth: width,
  gatheringMeta: gathering,
  headerCellTemplate: 'gatheringHeader',
  cellTemplate: 'attendanceCell',
  cssClass: `roster-col-idx-${index}`,
});

export const dummyColumn = () => ({
  caption: '',
  cssClass: 'dummy-column',
  allowHiding: false,
  showInColumnChooser: false,
  allowExporting: false,
});

/** Footer: newcomer pill, "Attendance:" and one "count[/enrolled]" per gathering. */
export const summaryOptions = (gatherings: Gathering[], registry: Map<string, Gathering>) => {
  const totalItems: any[] = [
    {
      column: 'attendee_name',
      summaryType: 'custom',
      alignment: 'left',
      cssClass: 'roster-footer-newcomer-cell',
      customizeText: () => '',
    },
    {
      column: 'total_attendances',
      summaryType: 'custom',
      alignment: 'right',
      cssClass: 'roster-footer-label-cell',
      customizeText: () => 'Attendance:',
    },
  ];

  gatherings.forEach((gathering, index) => {
    const colId = getColumnIdentifier(gathering);
    totalItems.push({
      column: colId,
      name: `summary_${colId}`,
      summaryType: 'custom',
      alignment: 'center',
      cssClass: `roster-footer-cell roster-col-idx-${index}`,
      customizeText: (itemInfo: any) => {
        const reg = registry.get(colId);
        const count = reg?.attendances_count ?? itemInfo?.value ?? 0;
        return formatAttendanceDisplay(count, reg?.enrolled_count ?? null);
      },
    });
  });

  return {
    totalItems,
    calculateCustomSummary: (options: any) => {
      if (options.summaryProcess === 'finalize') {
        const colId = options.name ? options.name.replace(/^summary_/, '') : null;
        if (colId) {
          options.totalValue = registry.get(colId)?.attendances_count ?? 0;
        }
      }
    },
  };
};

/**
 * Rebuilding the columns keeps what the user arranged: grouping, sorting, visibility and width.
 * `read(dataField, option)` returns the current column option of the grid.
 */
export const keepColumnState = (
  columns: any[],
  read: (dataField: string, option: string) => any,
  context: ColumnContext,
): any[] => {
  columns.forEach((col) => {
    if (!col.dataField) return;
    const groupIndex = read(col.dataField, 'groupIndex');
    if (groupIndex !== undefined && groupIndex !== null && groupIndex !== -1) col.groupIndex = groupIndex;
    const sortOrder = read(col.dataField, 'sortOrder');
    if (sortOrder) col.sortOrder = sortOrder;
    const sortIndex = read(col.dataField, 'sortIndex');
    if (sortIndex !== undefined && sortIndex !== null) col.sortIndex = sortIndex;

    if (col.dataField === 'grade') {
      col.visible = context.gradeVisible;
    } else {
      const visible = read(col.dataField, 'visible');
      if (visible !== undefined && visible !== null) col.visible = visible;
    }

    const width = read(col.dataField, 'width');
    if (width !== undefined && width !== null && !(col.dataField === 'team__display_name' && width > 100)) {
      col.width = context.isMobile && col.dataField === 'attendee_name' && width > 180
        ? attendeeDefaultWidth(context.isMobile, context.showPhotos)
        : width;
    }
  });
  return columns;
};

/**
 * What a cell exports to Excel instead of the grid's own value, or undefined to keep that.
 * `meta` is the gathering of a gathering column.
 */
export const exportCellValue = (gridCell: any, meta: any, isMultiMeet: boolean): string | undefined => {
  if (gridCell.rowType !== 'data' || !gridCell.column) return undefined;
  const { column, data } = gridCell;
  if (meta) {
    if (!meta.id || !data) return undefined;
    if (isCheckedOut(data, meta.id)) return 'Checked Out';
    return isCheckedIn(data, meta.id) ? 'Checked In' : '';
  }
  if (!isMultiMeet || !data || !data.attendingmeets) return undefined;
  const field = column.dataField === 'team__display_name'
    ? 'team_name'
    : column.dataField === 'character__display_name' ? 'character_name' : null;
  if (!field) return undefined;
  return data.attendingmeets.map((am: any) => `${am.meet_name || 'Meet'}: ${am[field] || ''}`).join('\n');
};

/** Stylesheet text shading one gathering column (header, rows, alternate, hover and selected rows). */
export const columnHighlightCss = (colIndex: number | null): string => {
  if (colIndex === null || colIndex === undefined) return '';
  const grid = '#rosters-datagrid-container .dx-datagrid';
  const col = `.roster-col-idx-${colIndex}`;
  const rows = `${grid}-rowsview .dx-data-row`;
  return [
    `${grid}-headers ${col} { background-color: #cfe2ff; }`,
    `${rows} > td${col} { background-color: rgba(13, 110, 253, 0.08); }`,
    `${rows}.dx-row-alt > td${col} { background-color: rgba(13, 110, 253, 0.16); }`,
    `${rows}.dx-state-hover > td${col} { background-color: rgba(13, 110, 253, 0.22); }`,
    `${rows}.dx-selection > td${col} { background-color: #a3e0c0; }`,
  ].join('\n');
};
