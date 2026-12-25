/**
 * Pure rules of the enrollment (attendingmeet) dialog: which meets and enrollments it offers, the
 * form it shows, and what is sent back to the server.
 */
import { FilterState } from '../types';

export interface Lookups {
  meets: any[];
  characters: any[];
  categories: any[];
  teams: any[];
}

export const emptyLookups = (): Lookups => ({ meets: [], characters: [], categories: [], teams: [] });

const isSelected = (selected: Set<any>, meet: any): boolean =>
  selected.has(meet.slug) || selected.has(meet.id) || selected.has(String(meet.id));

/** Ids of the meets chosen in the page filter (the filter holds slugs). */
export const selectedMeetIds = (selected: any[], meets: any[]): Set<any> => {
  const chosen = new Set(selected || []);
  return new Set(meets.filter((m) => isSelected(chosen, m)).map((m) => m.id));
};

export const selectedAssemblies = (selected: any[], meets: any[]): Set<any> => {
  const chosen = new Set(selected || []);
  return new Set(
    meets.filter((m) => isSelected(chosen, m) && m.assembly !== undefined && m.assembly !== null).map((m) => m.assembly),
  );
};

/** The meets chosen in the page filter, in filter order, for the dialog's meet dropdown. */
export const pageMeets = (
  selected: any[],
  meets: any[],
  meetsById: Map<string | number, any>,
  meetNames: Map<string | number, any>,
): Array<{ id: any; slug: string; display_name: string }> => {
  const result: any[] = [];
  const seen = new Set<string>();
  (selected || []).forEach((slugOrId) => {
    const meet = meets.find((m) => m.slug === slugOrId || m.id === slugOrId || String(m.id) === String(slugOrId))
      || meetsById.get(slugOrId) || meetsById.get(String(slugOrId));
    const id = meet ? meet.id : slugOrId;
    if (seen.has(String(id))) return;
    seen.add(String(id));
    result.push({
      id,
      slug: meet ? meet.slug : slugOrId,
      display_name: meet ? (meet.display_name || meet.name || slugOrId) : (meetNames.get(slugOrId) || String(slugOrId)),
    });
  });
  return result;
};

/** Ongoing enrollments first, then the most recently finished. */
export const sortEnrollments = <T extends { finish?: string | null }>(enrollments: T[]): T[] =>
  enrollments.slice().sort((a, b) => {
    if (!a.finish && !b.finish) return 0;
    if (!a.finish) return -1;
    if (!b.finish) return 1;
    return new Date(b.finish).getTime() - new Date(a.finish).getTime();
  });

export const enrollmentsOfMeet = (raw: any[], meetId: any): any[] =>
  sortEnrollments(raw.filter((am) => am.meet === meetId || String(am.meet) === String(meetId)));

export const enrollmentsOfMeets = (raw: any[], meetIds: Set<any>): any[] =>
  sortEnrollments(raw.filter((am) => meetIds.has(am.meet)));

export interface DefaultEnrollmentInput {
  meetId: any;
  lookups: Lookups;
  meetsById: Map<string | number, any>;
  filterData: FilterState;
  scheduledCategory: string | number;
  attendingId: any;
  now?: number;
}

/** The unsaved enrollment offered when the attendee has none for the meet. */
export const defaultEnrollment = (input: DefaultEnrollmentInput) => {
  const { meetId, lookups, meetsById, filterData, scheduledCategory, attendingId } = input;
  const meet = lookups.meets.find((m) => String(m.id) === String(meetId) || m.slug === meetId)
    || meetsById.get(meetId) || meetsById.get(String(meetId));

  const weeks = meet?.infos?.default_attendingmeet_in_weeks ? Number(meet.infos.default_attendingmeet_in_weeks) : 53;

  const now = input.now ?? Date.now();
  let startMs = now;
  if (filterData.startDate && filterData.endDate) {
    const from = new Date(filterData.startDate).getTime();
    const till = new Date(filterData.endDate).getTime();
    if (now < from || now > till) startMs = from;
  }

  let character = meet && meet.major_character;
  if (!character && meet && meet.assembly) {
    const inAssembly = lookups.characters.find((c) => c.assembly === meet.assembly && (c.slug === 'attendee' || c.display_name === 'Attendee'))
      || lookups.characters.find((c) => c.assembly === meet.assembly);
    if (inAssembly) character = inAssembly.id;
  }
  if (!character) character = lookups.characters[0]?.id || 1;

  return {
    isNew: true,
    meet: meet ? meet.id : (Number(meetId) || meetId),
    attending: attendingId || null,
    character,
    team: null,
    category: meet?.infos?.active_category || Number(scheduledCategory) || 1,
    start: new Date(startMs).toISOString(),
    finish: new Date(startMs + weeks * 7 * 24 * 60 * 60 * 1000).toISOString(),
    infos: { note: '' },
  };
};

export const enrollmentFormData = (am: any) => ({
  meet: am.meet,
  attending: am.attending,
  character: am.character,
  team: am.team || null,
  category: am.category,
  start: am.start ? new Date(am.start) : null,
  finish: am.finish ? new Date(am.finish) : null,
  note: (am.infos && am.infos.note) || '',
});

/** Items of `available` plus the enrollment's current choice, which must stay selectable. */
const withCurrent = (available: any[], all: any[], currentId: any): any[] => {
  if (currentId === undefined || currentId === null || available.some((item) => item.id === currentId)) return available;
  const current = all.find((item) => item.id === currentId);
  return current ? [current, ...available] : available;
};

/**
 * Meets and characters of the same assembly as the page's meets, teams of the page's meets.
 */
export const enrollmentChoices = (selected: any[], lookups: Lookups, am: any) => {
  const assemblies = selectedAssemblies(selected, lookups.meets);
  const meetIds = selectedMeetIds(selected, lookups.meets);
  const sameAssembly = (items: any[]) => (assemblies.size ? items.filter((i) => assemblies.has(i.assembly)) : items);
  const teams = meetIds.size ? lookups.teams.filter((t) => meetIds.has(t.meet)) : lookups.teams;
  return {
    meets: withCurrent(sameAssembly(lookups.meets), lookups.meets, am.meet),
    characters: withCurrent(sameAssembly(lookups.characters), lookups.characters, am.character),
    teams: withCurrent(teams, lookups.teams, am.team),
    categories: lookups.categories,
  };
};

const selectItem = (
  dataField: string,
  label: string,
  helpText: string,
  dataSource: any[],
  placeholder: string,
  extra: { required?: boolean; editor?: Record<string, any>; displayExpr?: string } = {},
) => ({
  dataField,
  editorType: 'dxSelectBox',
  label: { text: label },
  helpText,
  ...(extra.required ? { validationRules: [{ type: 'required' }] } : {}),
  editorOptions: {
    dataSource,
    valueExpr: 'id',
    displayExpr: extra.displayExpr || 'display_name',
    placeholder,
    ...(extra.editor || {}),
  },
});

const dateItem = (dataField: string, label: string, helpText: string) => ({
  dataField,
  editorType: 'dxDateBox',
  colSpan: 1,
  label: { text: label },
  helpText,
  validationRules: [{ type: 'required' }],
  editorOptions: {
    type: 'datetime',
    displayFormat: 'yyyy-MM-dd HH:mm',
    dateSerializationFormat: 'yyyy-MM-ddTHH:mm:ss',
  },
});

/** DxForm items; the first one is filled by the dialog's `header` template. */
export const enrollmentFormItems = (
  choices: ReturnType<typeof enrollmentChoices>,
  attendingItem: { id: any; attending_label: string },
  isMobile: boolean,
): any[] => [
  { colSpan: 1, cssClass: 'attendingmeets-top-left-header-item', label: { visible: false }, template: 'header' },
  {
    itemType: 'group',
    colSpan: 1,
    cssClass: 'attendingmeets-top-right-group',
    items: [
      selectItem('meet', 'Meet', "What's the activity?", choices.meets, 'Select meet...', {
        required: true,
        editor: { searchEnabled: true },
      }),
      selectItem('attending', 'Attending', 'who?', [attendingItem], 'Select attending...', {
        required: true,
        displayExpr: 'attending_label',
        editor: { readOnly: true },
      }),
      selectItem('character', 'Character', 'define participation role', choices.characters, 'Select character...', {
        required: true,
        editor: { searchEnabled: true },
      }),
    ],
  },
  {
    ...selectItem('team', 'Team', '(Optional) joining team', choices.teams, '(Optional) select team...', {
      editor: { showClearButton: true, searchEnabled: true },
    }),
    colSpan: 1,
  },
  {
    ...selectItem('category', 'Category', 'What type of participation?', choices.categories, 'Select category...', {
      required: true,
      editor: { showClearButton: true, searchEnabled: true },
    }),
    colSpan: 1,
  },
  dateItem('start', 'Start', 'participation start time in browser timezone'),
  dateItem('finish', 'Finish', 'participation end time in browser timezone'),
  {
    dataField: 'note',
    editorType: 'dxTextArea',
    label: { text: 'Note' },
    helpText: 'special memo',
    colSpan: isMobile ? 1 : 2,
    editorOptions: { autoResizeEnabled: true, minHeight: 60, placeholder: 'Special memo or note...' },
  },
];

export const enrollmentTabTitle = (am: any, meetNames: Record<string | number, string>): string => {
  const meetName = meetNames[am.meet] || am.meet__display_name || `Meet #${am.meet}`;
  const finish = am.finish ? am.finish.substring(0, 10) : 'Ongoing';
  return `${meetName} (${finish})`;
};

const toIso = (value: any): string | null => (value ? new Date(value).toISOString() : null);

export const enrollmentPayload = (formData: any, am: any, attendingId: any) => ({
  meet: formData.meet,
  attending: attendingId,
  character: formData.character,
  team: formData.team || null,
  category: formData.category,
  start: toIso(formData.start),
  finish: toIso(formData.finish),
  infos: { ...(am.infos || {}), note: formData.note !== undefined ? formData.note : (formData['infos.note'] || '') },
});

/**
 * Puts the saved enrollment into the row's list (the grid's shape of it), so that the check-in buttons
 * follow before the reload.
 */
export const applySavedEnrollment = (row: any, savedAm: any, am: any, formData: any, payload: any): void => {
  if (!row.attendingmeets) row.attendingmeets = [];
  const id = (savedAm && savedAm.id) || am.id;
  const meetId = Number(formData.meet || am.meet);
  const characterId = Number(formData.character || am.character);
  const categoryId = Number(formData.category || am.category);
  const teamId = formData.team || am.team || null;
  const item = {
    ...(savedAm || {}),
    id,
    attendingmeet_id: id,
    meet_id: meetId,
    meet: meetId,
    start: payload.start,
    finish: payload.finish,
    character_id: characterId,
    character: characterId,
    category_id: categoryId,
    category: categoryId,
    team_id: teamId,
    team: teamId,
    infos: payload.infos,
  };
  const index = findEnrollment(row, id, meetId);
  if (index >= 0) {
    row.attendingmeets[index] = { ...row.attendingmeets[index], ...item };
  } else {
    row.attendingmeets.push(item);
  }
};

export const findEnrollment = (row: any, id: any, meetId: number): number =>
  (row.attendingmeets || []).findIndex(
    (am: any) => (am.id && am.id === id)
      || (am.attendingmeet_id && am.attendingmeet_id === id)
      || Number(am.meet_id || am.meet) === meetId,
  );
