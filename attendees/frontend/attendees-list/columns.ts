/** The grid's columns: the fixed ones, one per chosen activity, then the contact columns. */
import type { AttendeeRow, Meet } from './types';

/** The meets to show for the ids chosen in the selector, in the order given. */
export const meetsByIds = (meets: Meet[], ids: number[]): Meet[] =>
  ids.map((id) => meets.find((meet) => meet.id === id)).filter((meet): meet is Meet => Boolean(meet));

export const familiesOf = (row: any): string | undefined =>
  row?.folkattendee_set
    ?.filter((fa: any) => fa.folk?.category === 0) // 0 is family
    .map((fa: any) => fa.folk?.display_name?.replace(/family/i, '').trim())
    .join();

export const maybeBirthday = (row: any): string | null =>
  row && row.estimated_birthday ? row.estimated_birthday.replace('1800-', '????-') : null;

/**
 * One line of an activity's header filter, with its warning as a tooltip. A function, because the grid's
 * filter list is its own widget and does not see the named templates (slots) of the grid.
 */
function meetFilterItem(item: { text: string }): HTMLElement {
  const label = document.createElement('span');
  label.title = 'Select all will NOT work';
  label.textContent = item.text;
  return label;
}

export function meetColumn(meet: Meet) {
  const filter = (text: string, operator: '=' | '<>') => ({
    text,
    value: ['attendings__meets__slug', operator, meet.slug],
    template: meetFilterItem,
  });
  return {
    caption: meet.display_name,
    dataField: meet.slug,
    allowSearch: false,
    allowSorting: true,
    headerFilter: { dataSource: [filter(meet.display_name, '='), filter('- Not attending', '<>')] },
    dataType: 'string' as const,
    calculateCellValue: (row: AttendeeRow) =>
      row.attendingmeets?.find((am) => am.meet_slug === meet.slug)?.attendingmeet_category ?? null,
    cellTemplate: 'meetCell',
  };
}

export function buildColumns(meets: Meet[], divisions: unknown): any[] {
  return [
    {
      caption: 'Full name',
      cssClass: 'full-name',
      dataField: 'infos.names',
      name: 'infos.names.original',
      dataType: 'string',
      fixed: true,
      fixedPosition: 'left',
      allowHeaderFiltering: false,
      cellTemplate: 'fullNameCell',
    },
    {
      dataField: 'folks__display_name',
      caption: 'Families',
      calculateCellValue: familiesOf,
      allowSearch: true,
      allowHeaderFiltering: false, // would need a lookup, and two Chinese writing systems get in the way
      allowFiltering: true,
      allowSorting: true,
      visible: false,
    },
    { caption: 'attendee id', dataField: 'id', visible: false },
    { dataField: 'first_name', visible: false },
    { dataField: 'last_name', visible: false },
    { dataField: 'last_name2', visible: false },
    { dataField: 'first_name2', visible: false },
    {
      dataField: 'actual_birthday',
      caption: 'birthday YMD',
      dataHtmlTitle: 'YYYY-MM-DD',
      allowSearch: false,
      visible: false,
    },
    {
      dataField: 'estimated_birthday',
      caption: 'birthday maybe',
      dataHtmlTitle: 'guessed birthday MM-DD',
      calculateCellValue: maybeBirthday,
      allowSearch: false,
      visible: false,
    },
    {
      dataHtmlTitle: 'click to sort, or click the funnel to select',
      caption: 'division & attendance',
      dataField: 'division',
      allowSearch: false,
      cellTemplate: 'divisionCell',
      lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: divisions },
    },
    ...meets.map(meetColumn),
    {
      dataHtmlTitle: 'click to sort, or type to search. Typing partial date works too',
      dataField: 'visitor_since',
      caption: 'Visit since',
      allowHeaderFiltering: false,
    },
    {
      dataHtmlTitle: 'click to sort, or type to search',
      dataField: 'folkcities',
      caption: 'family cities',
      allowHeaderFiltering: false, // would need a lookup by locality id to avoid duplicates
      cellTemplate: 'folkCitiesCell',
    },
    {
      caption: 'Phone',
      dataField: 'infos.contacts',
      name: 'infos.contacts.phones',
      allowSorting: false,
      dataType: 'string',
      allowHeaderFiltering: false,
      editorOptions: { placeholder: 'number only' },
      cellTemplate: 'phoneCell',
    },
    {
      caption: 'Email',
      dataField: 'infos.contacts',
      name: 'infos.contacts.emails',
      allowSorting: false,
      dataType: 'string',
      allowHeaderFiltering: false,
      cellTemplate: 'emailCell',
    },
    { dataField: 'created', visible: false, dataType: 'datetime' },
    { dataField: 'modified', visible: false, dataType: 'datetime' },
  ];
}
