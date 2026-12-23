/** How the grid's cells are written into the spreadsheet. */
import { valuesByMatchingKeys } from './contacts';

export interface ExportContext {
  meetSlugs: Set<string>;
  pausedCategory: number;
  /** Prefix of an attendee page's address. */
  attendeeBaseUrl: string;
}

export function customizeExcelCell({ gridCell, excelCell }: any, context: ExportContext): void {
  if (gridCell.rowType !== 'data') return;
  const { column, value, data } = gridCell;

  if (['infos.names', 'infos.contacts'].includes(column.dataField)) {
    switch (column.name) {
      case 'infos.contacts.emails':
        excelCell.value = valuesByMatchingKeys(value, /email/i).join();
        break;
      case 'infos.contacts.phones':
        excelCell.numFmt = '@';
        excelCell.value = valuesByMatchingKeys(value, /phone/i).join();
        break;
      case 'infos.names.original':
        excelCell.value = { text: value.original, hyperlink: context.attendeeBaseUrl + data.id };
        excelCell.font = { color: { argb: 'FF0000FF' }, underline: true };
        break;
      default:
        excelCell.value = value;
    }
    excelCell.alignment = { horizontal: 'left' };
  } else if (context.meetSlugs.has(column.name)) {
    if (value) excelCell.value = context.pausedCategory === value ? 'Paused' : 'Yes';
    else excelCell.value = 'No';
  }
}
