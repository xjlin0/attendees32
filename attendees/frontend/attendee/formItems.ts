/**
 * The layout of the main form. `template: 'name'` is a slot of the DxForm in AttendeeForm.vue;
 * buttons have unique names so the page can switch them on and off.
 */
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { customContactKeys } from './logic/contacts';
import { birthdayProblem, DIGITS_AND_DASHES, PARTIAL_DATE_MESSAGE } from './logic/rules';
import type { Page } from './page';
import { joinCharacterStore, newPersonFamilyStore, newPersonRoleStore } from './stores/lookups';

/** What the form needs from the component that renders it. */
export interface FormHost {
  page: Page;
  form: () => any;
  submit: (event: any, confirmMessage: string, headers: Record<string, unknown>) => void;
  remove: () => void;
  /** New person only: is "Add the new person to a family?" ticked. */
  addToFamily: () => boolean;
  join: { meetId: string | null; meetName: string | null };
}

const noLabel = { location: 'top' as const, text: ' ', showColon: false };
const stringLength = (max: number, more: Record<string, unknown> = {}) => ({
  type: 'stringLength',
  max,
  message: `No more than ${max} characters`,
  ...more,
});

export const basicInfoItems = (host: FormHost, contacts: Record<string, unknown>): any[] => {
  const { page } = host;
  const nameRule = (more: Record<string, unknown> = {}) => ({
    type: 'custom',
    message: 'first or last name is required',
    validationCallback: () => {
      const data = host.form().option('formData');
      return data.first_name || data.last_name || data.first_name2 || data.last_name2;
    },
    ...more,
  });
  const shows = page.divisionShows[page.record.division || page.divisions[0].id];
  const phone = (number: 1 | 2, helpText: string) => ({
    colSpan: 7,
    dataField: `infos.contacts.phone${number}`,
    helpText,
    label: { text: `phone${number}` },
    editorOptions: { attr: { autocomplete: false } },
    template: `phone${number}`, // the pattern rule is on the editor, see PhoneField.vue
  });
  const email = (number: 1 | 2, helpText: string) => ({
    colSpan: 7,
    dataField: `infos.contacts.email${number}`,
    helpText,
    label: { text: `email${number}` },
    validationRules: [{ type: 'email', message: 'Email is invalid' }],
  });

  return [
    {
      colSpan: 7,
      dataField: 'last_name',
      editorOptions: { placeholder: 'English' },
      validationRules: [nameRule(), stringLength(25)],
    },
    {
      colSpan: 7,
      dataField: 'first_name',
      editorOptions: { placeholder: 'English' },
      validationRules: [nameRule({ reevaluate: true }), stringLength(25, { reevaluate: true })],
    },
    {
      colSpan: 7,
      dataField: 'division',
      editorType: 'dxSelectBox',
      isRequired: true,
      label: { text: 'Major Division' },
      editorOptions: {
        valueExpr: 'id',
        displayExpr: 'display_name',
        placeholder: 'Select a value...',
        dataSource: new DataSource({
          store: new CustomStore({ key: 'id', loadMode: 'raw', load: () => page.divisions as any }),
        }),
        onValueChanged: (e: any) => {
          for (const [item, visible] of Object.entries(page.divisionShows[e.value] || {})) {
            host.form().itemOption(`basic-info-container.${item}`, 'visible', visible);
          }
        },
      },
    },
    { colSpan: 7, label: { text: '(中文) 姓' }, dataField: 'last_name2', validationRules: [nameRule(), stringLength(8)] },
    { colSpan: 7, label: { text: '(中文) 名' }, dataField: 'first_name2', validationRules: [nameRule(), stringLength(12)] },
    {
      colSpan: 7,
      dataField: 'gender',
      editorType: 'dxSelectBox',
      isRequired: true,
      editorOptions: {
        dataSource: [{ name: 'MALE' }, { name: 'FEMALE' }, { name: 'UNSPECIFIED' }],
        valueExpr: 'name',
        displayExpr: 'name',
      },
      validationRules: [{ type: 'required', message: 'gender is required' }],
    },
    {
      colSpan: 7,
      dataField: 'actual_birthday',
      helpText: 'month / day / year',
      editorType: 'dxDateBox',
      label: { text: 'Real birthday' },
      validationRules: [
        {
          type: 'custom',
          message: "Birthday can't be future, and year should be 4 digit, like 1980 instead of  2 digit 80",
          validationCallback: (e: any) => {
            const problem = birthdayProblem(e.value);
            if (problem) e.rule.message = problem;
            return !problem;
          },
        },
      ],
      editorOptions: {
        showClearButton: true,
        placeholder: 'click calendar',
        elementAttr: { title: 'month, day and year are all required' },
      },
    },
    {
      colSpan: 7,
      dataField: 'estimated_birthday',
      helpText: 'month & day is optional',
      label: { text: 'estimated birthday' },
      editorOptions: {
        showClearButton: true,
        placeholder: 'YYYY-MM-DD',
        elementAttr: {
          title:
            'Enter your best guess year for the age estimation, please enter year 1800 if year unknown. YYYY-MM or YYYY is also acceptable',
        },
      },
      validationRules: [{ type: 'pattern', pattern: DIGITS_AND_DASHES, message: PARTIAL_DATE_MESSAGE }],
    },
    {
      colSpan: 7,
      dataField: 'deathday',
      label: { text: 'death date' },
      editorType: 'dxDateBox',
      editorOptions: { showClearButton: true, placeholder: 'click calendar' },
    },
    phone(1, 'Will be in directory'),
    phone(2, 'Will NOT be in directory'),
    { colSpan: 7, dataField: 'infos.names.nick', label: { text: 'nick name' } },
    email(1, 'Will be in directory'),
    email(2, 'Will NOT be in directory'),
    {
      colSpan: 7,
      visible: shows['infos-grade'],
      name: 'infos-grade',
      dataField: 'infos.fixed.grade',
      label: { text: 'School grade' },
      editorType: 'dxSelectBox',
      editorOptions: {
        items: page.grades,
        displayExpr: 'label',
        valueExpr: 'id',
        searchEnabled: true,
        showClearButton: true,
        placeholder: 'N/A',
      },
    },
    {
      colSpan: 7,
      dataField: 'infos.fixed.insurer',
      name: 'infos-insurer',
      visible: shows['infos-insurer'],
      label: { text: 'Medical' },
    },
    { colSpan: 7, dataField: 'infos.fixed.food_pref', label: { text: 'Food pref' } },
    ...customContactKeys(contacts).map((key) => ({
      colSpan: 7,
      dataField: 'infos.contacts.' + key,
      label: { text: key },
    })),
  ];
};

const group = (caption: string, items: any[], more: Record<string, unknown> = {}) => ({
  itemType: 'group' as const,
  colSpan: 24,
  colCount: 24,
  cssClass: 'h6',
  caption,
  items,
  ...more,
});

const block = (dataField: string, template: string) => ({ colSpan: 24, dataField, label: noLabel, template });

/** New person only: which family to join, and records that may be the same person. */
const newPersonGroups = (host: FormHost) => {
  const { page, join } = host;
  const whenAddingToFamily = (message: string) => ({
    type: 'custom',
    reevaluate: true,
    message,
    validationCallback: (e: any) => (host.addToFamily() ? e.value : true),
  });
  const lookup = (store: CustomStore, valueExpr: string, displayExpr: string, placeholder: string) => ({
    valueExpr,
    displayExpr,
    placeholder,
    dataSource: new DataSource({ paginate: false, store }),
  });

  const groups = [
    group(
      'Add the new person to a family?',
      [
        {
          colSpan: 18,
          dataField: 'folk_id',
          editorType: 'dxLookup',
          label: { text: 'Family' },
          validationRules: [whenAddingToFamily('Selection of a (new) family is required')],
          editorOptions: lookup(newPersonFamilyStore(page), 'id', 'display_name', 'Select or search ...'),
        },
        {
          colSpan: 6,
          dataField: 'role',
          editorType: 'dxLookup',
          label: { text: 'Family Role' },
          validationRules: [whenAddingToFamily('Family Role is required')],
          editorOptions: lookup(newPersonRoleStore(page), 'id', 'title', 'Select one...'),
        },
      ],
      { cssClass: 'h6 not-shrinkable leading-checkbox' },
    ),
    group("Maybe it already exists, so there's no need to create new?", [
      { ...block('duplicates_new_attendee', 'duplicates'), name: 'duplicatesForNewAttendeeDatagrid' },
    ]),
  ];

  if (!join.meetId) return groups;

  const characters = new DataSource({
    paginate: false,
    store: joinCharacterStore(page, join.meetId),
    // the meet's first character is preselected
    onChanged: () => {
      const editor = host.form()?.getEditor('character');
      if (editor) editor.option('value', editor.getDataSource().items()[0]?.slug);
    },
  });
  return [
    group(
      `What is the Character of the new member joining the meet "${join.meetName}"?`,
      [
        {
          colSpan: 12,
          dataField: 'character',
          editorType: 'dxLookup',
          isRequired: true,
          label: { text: 'Joining Character' },
          editorOptions: {
            valueExpr: 'slug',
            displayExpr: 'display_name',
            placeholder: 'Select a value...',
            dataSource: characters,
            onInitialized: (e: any) => e.component.getDataSource().reload(),
          },
        },
      ],
      { cssClass: 'h6 not-shrinkable' },
    ),
    ...groups,
  ];
};

/** Existing person only: everything below the save buttons. */
const relatedGroups = () => [
  group('Addresses', [{ colSpan: 24, name: 'places', label: noLabel, template: 'places' }]),
  group('Families: Except current attendee, double click table cells to edit if editing mode is on. Click away or hit Enter to save', [
    { colSpan: 20, dataField: 'folkattendee_set', name: 'familyAttrs', label: { text: 'families' }, template: 'familyButtons' },
    {
      colSpan: 4,
      dataField: 'add_new_attendee',
      editorType: 'dxDropDownButton',
      label: { location: 'left', text: ' ', showColon: false },
      editorOptions: {
        disabled: true,
        text: '+New family member',
        hint: 'Need at least one family to add family members',
        icon: 'user',
        items: [],
        keyExpr: 'id',
        displayExpr: (item: any) => (item ? `Add to ${item.display_name} family` : null),
        onItemClick: (item: any) => {
          window.location.href = `new?familyId=${item.itemData.id}&familyName=for%20${item.itemData.display_name}`;
        },
      },
    },
    { ...block('folkattendee_set', 'familyGrid'), name: 'familyAttendeeDatagrid' },
  ]),
  group(
    'Relationships: double click table cells to edit if editing mode is on. Click away or hit Enter to save',
    [block('relationship_set', 'relationshipGrid')],
    { apiUrlName: 'api_attendee_relationships_view_set' },
  ),
  group(
    'Education: double click table cells to edit if editing mode is on. Click away or hit Enter to save',
    [block('past_education_set', 'educationGrid')],
    { apiUrlName: 'api_categorized_pasts_view_set_education' },
  ),
  group(
    'Status: double click table cells to edit if editing mode is on. Click away or hit Enter to save',
    [block('past_status_set', 'statusGrid')],
    { apiUrlName: 'api_categorized_pasts_view_set_status' },
  ),
  group('Other notes', [block('past_note_set', 'noteGrid')], { apiUrlName: 'api_categorized_pasts_view_set_note' }),
  group("Usually joins: register groups by buttons, or click 'edit' to join activities", [
    {
      colSpan: 24,
      dataField: 'attendingmeets',
      cssClass: 'attendings-buttons',
      label: { text: 'registrant/group' },
      template: 'attendingButtons',
    },
    block('attendingmeets_set', 'attendingMeetGrid'),
  ]),
];

export const pastButtonName = (categoryId: number) => `past-${categoryId}`;

const buttons = (host: FormHost) => {
  const { page } = host;
  const button = (name: string, buttonOptions: Record<string, unknown>) => ({
    itemType: 'button' as const,
    name,
    colSpan: 3,
    horizontalAlignment: 'left' as const,
    buttonOptions: { disabled: !page.state.editing, ...buttonOptions },
  });

  const save = button('save', {
    elementAttr: { class: 'attendee-form-submits' },
    text: 'Save details & photo',
    icon: 'save',
    hint: 'save attendee data in the page',
    type: 'default',
    useSubmitBehavior: false,
    onClick: (e: any) => host.submit(e, 'Are you sure?', {}),
  });
  if (page.isNew) return [save];

  return [
    save,
    button('dead', {
      elementAttr: { class: 'attendee-form-dead' },
      text: 'Pass away',
      icon: 'fas fa-dizzy',
      hint: "Attendee sadly passed away, let's ending all activities",
      type: 'danger',
      stylingMode: 'outlined',
      useSubmitBehavior: false,
      onClick: (e: any) =>
        host.submit(e, 'Did attendee die? All activities of the attendee will be ended (not deleted).', {
          'X-End-All-Attendee-Activities': true,
        }),
    }),
    button('delete', {
      elementAttr: { class: 'attendee-form-delete' },
      disabled: !page.state.editing || !!page.record.is_removed,
      text: 'Delete attendee',
      icon: 'trash',
      hint: "delete attendee's all data in the page",
      type: 'danger',
      onClick: host.remove,
    }),
    ...Object.entries(page.pastsToAdd).map(([name, categoryId]) =>
      button(pastButtonName(categoryId), {
        elementAttr: { class: 'attendee-form-submits', id: `for-past-category-${categoryId}` },
        text: name,
        icon: 'plus',
        hint: `This attendee is NOT ${name}, click to add attendee to ${name}`,
        type: 'success',
        stylingMode: 'outlined',
        useSubmitBehavior: false,
        onClick: (e: any) => host.submit(e, `Are you sure to add ${name}?`, { 'X-Add-Past': categoryId }),
      }),
    ),
  ];
};

export const formItems = (host: FormHost): any[] => {
  const { page } = host;
  const basics = [
    {
      itemType: 'group' as const,
      colSpan: 4,
      cssClass: 'h6',
      caption: 'Photo',
      items: [{ dataField: 'photo_path', label: noLabel, template: 'photo' }, { template: 'photoUploader' }],
    },
    {
      itemType: 'group' as const,
      colSpan: 20,
      colCount: 21,
      name: 'basic-info-container',
      cssClass: 'h6',
      caption: 'Basic info: Fields after nick name can be removed by clearing & save',
      items: basicInfoItems(host, page.record.infos?.contacts || {}),
    },
  ];
  const actions = group('', buttons(host), { cssClass: 'h6 not-shrinkable', caption: undefined });
  const items: any[] = page.isNew ? [...basics, ...newPersonGroups(host), actions] : [...basics, actions, ...relatedGroups()];
  return items.filter((item) => page.allowed(item.apiUrlName));
};
