import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import AttendancesGrid from './AttendancesGrid.vue';

// Only the options the page hands the grid are of interest here: loading the real widgets starts
// DevExtreme's theme timer, which outlives the test environment.
const passed = vi.hoisted(() => ({}) as Record<string, any>);
vi.mock('devextreme-vue/data-grid', () => ({
  DxDataGrid: {
    inheritAttrs: false,
    setup: (_: unknown, { attrs }: { attrs: Record<string, any> }) => {
      Object.assign(passed, attrs);
      return () => null;
    },
  },
}));
vi.mock('../../shared/occasionUi', () => ({ centeredNotify: vi.fn(), exportGridToExcel: vi.fn() }));

describe('attendances grid', () => {
  it('keeps the export menu texts of DevExtreme 21', () => {
    mount(AttendancesGrid, { props: { endpoints: {} as any, filters: {} as any } });
    expect(passed.export).toEqual({
      enabled: true,
      allowExportSelectedData: true,
      texts: { exportAll: 'Export all data', exportSelectedRows: 'Export selected rows' },
    });
  });
});
