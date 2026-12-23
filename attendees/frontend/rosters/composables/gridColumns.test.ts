import { describe, it, expect } from 'vitest';
import {
  columnCaption,
  columnHighlightCss,
  exportCellValue,
  fixedColumns,
  gatheringColumn,
  gatheringColumnWidth,
  keepColumnState,
  summaryOptions,
} from './gridColumns';

const start = new Date(2026, 0, 4, 9, 5).toISOString();
const rows = [{ attendances: [{ gathering_id: 7, category_id: 9 }] }];

describe('gathering columns', () => {
  it('names the meet in the caption only with several meets', () => {
    const names = new Map([['1', 'The Rock']]);
    expect(columnCaption({ meet_id: 1, start }, false, names)).toBe('1/4 09:05');
    expect(columnCaption({ meet_id: 1, start }, true, names)).toBe('The Rock\n1/4 09:05');
  });

  it('is wider while somebody is checked in', () => {
    expect(gatheringColumnWidth(rows, 7)).toBe(150);
    expect(gatheringColumnWidth(rows, 8)).toBe(100);
    expect(gatheringColumnWidth(rows, null)).toBe(100);
  });

  it('identifies a column by gathering id, else by meet and start', () => {
    expect(gatheringColumn({ id: 7 }, 2, 100, 'c')).toMatchObject({ name: '7', cssClass: 'roster-col-idx-2' });
    expect(gatheringColumn({ id: null, meet_id: 1, start }, 0, 100, 'c').name).toBe(`future_1_${start}`);
  });

  it('shows count over enrolled in the footer', () => {
    const registry = new Map<string, any>([['7', { attendances_count: 3, enrolled_count: 10 }]]);
    const summary = summaryOptions([{ id: 7 }], registry);
    expect(summary.totalItems.map((item) => item.column)).toEqual(['attendee_name', 'total_attendances', '7']);
    expect(summary.totalItems[2].customizeText({ value: 0 })).toBe('3/10');
  });
});

describe('keepColumnState', () => {
  const context = { isMobile: false, gradeVisible: false };

  it('keeps grouping, sorting, visibility and width, but not an over-wide team column', () => {
    const state: Record<string, Record<string, any>> = {
      attendee_name: { sortOrder: 'asc', sortIndex: 0, width: 300 },
      grade: { visible: true },
      team__display_name: { groupIndex: 0, width: 400 },
      contacts: { visible: true },
    };
    const columns = keepColumnState(fixedColumns(context), (field, option) => state[field]?.[option], context);
    const by = Object.fromEntries(columns.map((c) => [c.dataField, c]));
    expect(by.attendee_name).toMatchObject({ sortOrder: 'asc', sortIndex: 0, width: 300 });
    expect(by.grade.visible).toBe(false);
    expect(by.team__display_name).toMatchObject({ groupIndex: 0, width: 80 });
    expect(by.contacts.visible).toBe(true);
  });
});

describe('export and highlight', () => {
  const cell = (data: any, dataField?: string) => ({ rowType: 'data', column: { dataField }, data });

  it('writes the check-in state of a gathering column', () => {
    expect(exportCellValue(cell(rows[0]), { id: 7 }, false)).toBe('Checked In');
    expect(exportCellValue(cell(rows[0]), { id: 8 }, false)).toBe('');
    expect(exportCellValue(cell(rows[0]), { id: null }, false)).toBeUndefined();
    expect(exportCellValue({ rowType: 'header' }, { id: 7 }, false)).toBeUndefined();
  });

  it('lists the team per meet only with several meets', () => {
    const data = { attendingmeets: [{ meet_name: 'A', team_name: 'x' }, { meet_name: 'B' }] };
    expect(exportCellValue(cell(data, 'team__display_name'), null, true)).toBe('A: x\nB: ');
    expect(exportCellValue(cell(data, 'team__display_name'), null, false)).toBeUndefined();
  });

  it('shades one column', () => {
    expect(columnHighlightCss(null as any)).toBe('');
    expect(columnHighlightCss(3)).toContain('.roster-col-idx-3 { background-color: #cfe2ff; }');
  });
});
