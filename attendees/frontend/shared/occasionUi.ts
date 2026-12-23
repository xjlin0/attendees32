/** The DevExtreme odds and ends shared by the Gatherings and Attendances pages. */
import notify from 'devextreme/ui/notify';
import { exportDataGrid } from 'devextreme/excel_exporter';

/** A toast in the middle of the window. */
export const centeredNotify = (message: string, type: 'success' | 'error' | 'info', displayTime: number): void => {
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, displayTime);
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
