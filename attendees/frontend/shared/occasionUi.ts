/** The DevExtreme odds and ends shared by the Gatherings and Attendances pages. */
import notify from 'devextreme/ui/notify';
import { exportDataGrid } from 'devextreme/excel_exporter';

/** A toast in the middle of the window. */
export const centeredNotify = (message: string, type: 'success' | 'error' | 'info', displayTime: number): void => {
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, displayTime);
};

/**
 * "Export selected rows" writes the rows the grid holds. Left alone, DevExtreme 23 asks a remote
 * grid's server for them again with a `filter` of their ids, which these endpoints do not apply:
 * the file then held rows nobody selected.
 */
export const exportSelectionAsHeld = (grid: any): void => {
  grid.option('loadItemsOnExportingSelectedItems', false); // not a documented (or prop-declared) option
};

/** DevExtreme 23 has no built-in export: write the workbook the 21.2 export button produced. */
export async function exportGridToExcel(e: any): Promise<void> {
  const [excel, fileSaver]: any[] = await Promise.all([import('exceljs'), import('file-saver')]);
  const Workbook = excel.Workbook || excel.default.Workbook;
  const saveAs = fileSaver.saveAs || fileSaver.default;
  const workbook = new Workbook();
  const worksheet = workbook.addWorksheet('Sheet');
  await exportDataGrid({
    component: e.component,
    worksheet,
    selectedRowsOnly: e.selectedRowsOnly,
    autoFilterEnabled: false,
  });
  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/octet-stream' }), 'DataGrid.xlsx');
}
