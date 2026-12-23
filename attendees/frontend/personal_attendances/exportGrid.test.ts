// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { Workbook } from 'exceljs';
import { saveAs } from 'file-saver';
import { exportGrid } from './exportGrid';

vi.mock('devextreme/excel_exporter', () => ({
  exportDataGrid: async ({ worksheet }: any) => {
    worksheet.addRow(['Attending']);
    worksheet.addRow(['Ann']);
  },
}));
vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

describe('exportGrid', () => {
  it('saves DataGrid.xlsx, repeating the header row in print', async () => {
    const e = { component: {}, cancel: false };
    await exportGrid(e);
    expect(e.cancel).toBe(true);

    const [blob, name] = vi.mocked(saveAs).mock.calls[0] as [Blob, string];
    expect(name).toBe('DataGrid.xlsx');
    const written = new Workbook();
    await written.xlsx.load((await blob.arrayBuffer()) as any);
    const sheet = written.getWorksheet('Sheet')!;
    expect(sheet.getCell('A2').value).toBe('Ann');
    expect(sheet.pageSetup.printTitlesRow).toBe('1:1');
  });
});
