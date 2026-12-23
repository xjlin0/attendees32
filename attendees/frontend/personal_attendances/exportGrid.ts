/** DevExtreme 23 no longer writes the workbook itself: build it with exceljs and hand it to the browser. */
import { exportDataGrid } from 'devextreme/excel_exporter';
import { Workbook } from 'exceljs';
import { saveAs } from 'file-saver';

export async function exportGrid(e: { component: any; selectedRowsOnly?: boolean; cancel?: boolean }): Promise<void> {
  e.cancel = true;
  const workbook = new Workbook();
  const worksheet = workbook.addWorksheet('Sheet');
  await exportDataGrid({ component: e.component, worksheet, selectedRowsOnly: e.selectedRowsOnly });
  worksheet.pageSetup.printTitlesRow = '1:1'; // repeat the header row on every printed page
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/octet-stream' }), 'DataGrid.xlsx');
}
