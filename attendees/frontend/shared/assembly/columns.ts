/** Columns of the two "attendings by assembly" grids. */
import CustomStore from 'devextreme/data/custom_store';
import { fetchForGrid, type FilterOption } from './filters';

const BIRTHDAY_HINT = 'Could be real or estimated, depends on user inputs';

export const birthday = (rowData: any): string | null => {
  const date = rowData.attendee.actual_birthday || rowData.attendee.estimated_birthday;
  return date ? new Date(date).toLocaleDateString() : null;
};

/** One hidden column per meet, shown while the meet is chosen. */
export const meetColumns = (meets: FilterOption[]) =>
  meets.map((meet) => ({
    visible: false,
    caption: meet.display_name,
    dataField: meet.slug,
    calculateCellValue: (rowData: any) => rowData.meets_info[meet.slug],
  }));

const idAndName = () => [
  { dataField: 'id', allowGrouping: false },
  { caption: 'attendee', dataField: 'attendee.display_label' },
];

const birthdayColumn = () => ({
  caption: 'Birthday',
  dataHtmlTitle: BIRTHDAY_HINT,
  dataField: 'attendee',
  calculateCellValue: birthday,
});

const attendeeColumn = (caption: string, field: string) => ({
  caption,
  dataField: `attendee.${field}`,
  calculateCellValue: (rowData: any) => field.split('.').reduce((value, key) => value?.[key], rowData.attendee),
});

export const allAttendingsColumns = (meets: FilterOption[]) => [
  ...idAndName(),
  ...meetColumns(meets),
  { caption: 'division', dataField: 'attendee.division_label' },
  attendeeColumn('grade', 'infos.fixed.grade'),
  birthdayColumn(),
  { caption: 'Age', dataHtmlTitle: BIRTHDAY_HINT, dataField: 'attendee.age', dataType: 'number' as const },
  attendeeColumn('Families/Caregivers', 'parents_notifiers_names'),
  attendeeColumn('Self emails', 'self_email_addresses'),
  attendeeColumn('Families emails', 'caregiver_email_addresses'),
  attendeeColumn('Self phones', 'self_phone_numbers'),
  attendeeColumn('Families phones', 'caregiver_phone_numbers'),
  attendeeColumn('Food pref', 'infos.fixed.food_pref'),
];

export const dataAttendingsColumns = (meets: FilterOption[], divisionsEndpoint: string) => [
  ...idAndName(),
  {
    dataField: 'attendee.division',
    lookup: {
      valueExpr: 'id',
      displayExpr: 'display_name',
      dataSource: { store: new CustomStore({ key: 'id', load: () => fetchForGrid(divisionsEndpoint) }) },
    },
  },
  ...meetColumns(meets),
  birthdayColumn(),
  attendeeColumn('Self emails', 'self_email_addresses'),
  attendeeColumn('Self phones', 'self_phone_numbers'),
];
