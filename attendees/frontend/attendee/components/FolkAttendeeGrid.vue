<!--
  The family (category 0) and relationship (category 25) grids: who is related to this person, grouped
  by family or circle. The two "scheduler / emergency contact" columns are stored on the person.
-->
<template>
  <DxDataGrid
    :id="`${isFamily ? 'family-attendee' : 'relationship'}-datagrid-container`"
    ref="grid"
    :data-source="dataSource"
    :columns="columns"
    v-bind="editingOption"
    :allow-column-reordering="true"
    :column-auto-width="true"
    :allow-column-resizing="true"
    column-resizing-mode="nextColumn"
    :row-alternation-enabled="true"
    :hover-state-enabled="true"
    :column-chooser="columnChooser"
    :load-panel="loadPanel"
    :word-wrap-enabled="false"
    :grouping="grouping"
    @init-new-row="onInitNewRow"
    @cell-prepared="onCellPrepared"
    @editing-start="onEditingStart"
    @editor-preparing="onEditorPreparing"
    @row-inserted="onRowInserted"
    @row-inserting="onRowInserting"
    @row-removing="onRowRemoving"
    @row-updating="onRowUpdating"
  >
    <template #attendeeCell="{ data }">
      <span v-if="data.value === page.attendeeId">{{ data.displayValue }}</span>
      <a v-else class="text-info" :href="page.dataset.attendeeUrn + data.value">{{ data.displayValue }}</a>
    </template>
    <template #fileLinkCell="{ data }">
      <span>
        <a v-if="data.value" :href="data.value" title="click to download a copy" target="blank">Download</a>
      </span>
    </template>
    <template #fileLinkEditor="{ data }">
      <span>
        <a
          v-if="data.value"
          class="folkattenee-file-link"
          :href="data.value"
          title="click to download a copy"
          target="blank"
        >{{ fileEdit.linkText }}</a>
      </span>
    </template>
    <template #fileEditor="{ data }">
      <div>
        <input
          id="folkattendee-file-clear"
          type="checkbox"
          name="folkattendee-file-clear"
          class="form-check-input"
          :disabled="!page.state.editing"
          @change="onClearToggle"
        />
        <label for="folkattendee-file-clear" class="form-check-label">delete current file</label>
        <DxFileUploader
          select-button-text="Select new file"
          :multiple="false"
          :accept="accept"
          :min-file-size="10"
          :max-file-size="maxFileSize"
          upload-mode="useForm"
          :disabled="fileEdit.disabled"
          @initialized="onUploader"
          @value-changed="() => data.setValue('File attached')"
        />
      </div>
    </template>
  </DxDataGrid>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { DxFileUploader } from 'devextreme-vue/file-uploader';
import { merge2d } from '../logic/contacts';
import { completeFolkInfos, isSecretFor, newFolkInfos } from '../logic/infos';
import type { Page } from '../page';
import { folkStore, relatedAttendeeStore, relationStore } from '../stores/lookups';
import { familyAttendeeStore } from '../stores/records';

const props = defineProps<{ page: Page; categoryId: 0 | 25 }>();
const emit = defineEmits<{ schedulersChanged: [attendeeId: string, change: any, deleting: boolean] }>();

const page = props.page;
const isFamily = props.categoryId === 0;
const displayName = isFamily ? 'Family' : 'Other';

const grid = ref<any>(null);
let firstFolkId: string | undefined;

const fileEdit = reactive({ linkText: 'Download', disabled: false });
const resetFileEdit = () => Object.assign(fileEdit, { linkText: 'Download', disabled: false });
const onUploader = (e: any) => {
  page.upload.uploader = e.component;
};
const accept =
  'application/msword, application/vnd.ms-excel, application/vnd.ms-powerpoint, application/vnd.openxmlformats-officedocument.wordprocessingml.document, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.openxmlformats-officedocument.presentationml.slideshow, text/plain, application/pdf, image/*';
const maxFileSize = 10 * 1024 * 1024;

const onClearToggle = (event: Event) => {
  const box = event.target as HTMLInputElement;
  if (!window.confirm('Are you sure?')) box.checked = !box.checked;
  if (box.checked) {
    page.upload.uploader?.option('value', []);
    fileEdit.disabled = true;
    fileEdit.linkText = 'will be deleted';
  } else {
    fileEdit.disabled = false;
    fileEdit.linkText = 'Download';
  }
};

const dataSource = {
  store: familyAttendeeStore(page, props.categoryId, displayName, {
    upload: () => ({
      file: page.upload.uploader?.option('value')?.[0],
      clearFile: !!document.querySelector<HTMLInputElement>('input#folkattendee-file-clear')?.checked,
    }),
    busy: (on) => {
      const instance = grid.value?.instance;
      if (on) instance?.beginCustomLoading('Uploading...');
      else instance?.endCustomLoading();
    },
  }),
};

const recordFlag = (map: 'schedulers' | 'emergency_contacts') => (row: any) =>
  !!page.record.infos?.[map]?.[row.attendee];

const shown = new Set(
  isFamily
    ? ['folk.id', 'role', 'attendee', 'display_order', 'schedulers', 'emergency_contacts', 'infos.show_secret', 'start', 'finish', 'infos.comment']
    : ['folk.id', 'attendee', 'role', 'display_order', 'infos.show_secret', 'start', 'finish', 'infos.comment', 'file', 'file_path'],
);

const columns = [
  {
    dataField: 'folk.id',
    validationRules: [{ type: 'required' }],
    caption: displayName,
    groupIndex: 0,
    lookup: {
      valueExpr: 'id',
      displayExpr: 'display_name',
      dataSource: { store: folkStore(page, props.categoryId, (id) => (firstFolkId = id)) },
    },
  },
  {
    dataField: 'role',
    validationRules: [{ type: 'required' }],
    caption: 'Role',
    lookup: {
      valueExpr: 'id',
      displayExpr: 'title',
      dataSource: {
        store: relationStore(page, props.categoryId),
        // 38 (passenger) is disabled on purpose, to avoid duplicating relationships for counselors
        postProcess: (data: any[]) => data.map((x) => (x.id === 38 ? Object.assign(x, { disabled: true }) : x)),
      },
    },
  },
  {
    dataField: 'attendee',
    validationRules: [{ type: 'required' }],
    cellTemplate: 'attendeeCell',
    lookup: {
      valueExpr: 'id',
      displayExpr: (item: any) => {
        if (!item) return null;
        const division = page.divisionNames[item.division] ? ` [${page.divisionNames[item.division]}]` : '';
        const deathday = item.deathday ? ', death date: ' + item.deathday : '';
        return `(${item.gender[0]}) ${item.infos.names.original}${division}${deathday}`;
      },
      dataSource: { store: relatedAttendeeStore(page) },
    },
  },
  {
    dataHtmlTitle: 'parents: 0~9, kids: 10~99',
    dataField: 'display_order',
    caption: 'Rank',
    dataType: 'number',
  },
  {
    apiUrlName: 'api_attendee_folkattendee_scheduler_column',
    dataHtmlTitle: "Who can see/update main attendee's activities",
    dataField: 'schedulers',
    caption: 'Scheduler',
    calculateCellValue: recordFlag('schedulers'),
  },
  {
    dataField: 'emergency_contacts',
    dataHtmlTitle: 'Who should be notified if main attendee is in emergency',
    caption: 'Emergency contact',
    calculateCellValue: recordFlag('emergency_contacts'),
  },
  {
    apiUrlName: 'api_attendee_folkattendee_secret_column',
    dataHtmlTitle: 'Only you, not other users, can see this relationship',
    caption: 'Secret?',
    dataType: 'boolean',
    dataField: 'infos.show_secret',
    calculateCellValue: (row: any) => isSecretFor(row.infos, page.userAttendeeId),
  },
  { dataField: 'infos.comment', caption: 'Comment', dataType: 'string' },
  {
    dataField: 'file_path',
    caption: 'Current File',
    allowFiltering: false,
    allowSorting: false,
    allowGrouping: false,
    allowHeaderFiltering: false,
    cellTemplate: 'fileLinkCell',
    editCellTemplate: 'fileLinkEditor',
  },
  {
    dataField: 'start',
    dataType: 'date',
    editorOptions: { dateSerializationFormat: 'yyyy-MM-dd', showClearButton: true },
  },
  {
    dataField: 'finish',
    dataType: 'date',
    editorOptions: { dateSerializationFormat: 'yyyy-MM-dd', showClearButton: true },
  },
  {
    dataField: 'file',
    caption: 'File Operation',
    visible: false,
    allowFiltering: false,
    allowSorting: false,
    editCellTemplate: 'fileEditor',
  },
].filter((column) => shown.has(column.dataField) && page.allowed(column.apiUrlName));

/** The edit popup's fields, rebuilt each time the editing switch is used. */
const editing = (enabled: boolean) => {
  const scheduleHelp = `Can subject alter ${page.record.infos.names.original} schedule?`;
  const items: any[] = isFamily
    ? [
        { dataField: 'folk.id', helpText: "In who's relationship?" },
        { dataField: 'role', helpText: "subject's relation" },
        { dataField: 'attendee', helpText: 'subject' },
        { dataField: 'display_order', helpText: 'For sorting display, parents: 0~9, kids: 10~99' },
        { dataField: 'schedulers', apiUrlName: 'api_attendee_folkattendee_scheduler_column', helpText: scheduleHelp },
        { dataField: 'emergency_contacts', helpText: 'If the main attendee is in emergency, should the subject be notified?' },
        {
          dataField: 'infos.show_secret',
          apiUrlName: 'api_attendee_folkattendee_secret_column',
          helpText: 'Is this secret between you and the main attendee? Others cannot see if checked',
        },
        { dataField: 'start', helpText: 'start time of the relationship' },
        { dataField: 'finish', helpText: 'end time of the relationship' },
        {
          dataField: 'infos.comment',
          helpText: 'special memo',
          editorType: 'dxTextArea',
          colSpan: 2,
          editorOptions: { autoResizeEnabled: true },
        },
      ]
    : [
        { dataField: 'folk.id', helpText: "In who's relationship?" },
        { dataField: 'attendee', helpText: 'subject' },
        { dataField: 'display_order', helpText: 'For sorting display' },
        {
          dataField: 'infos.show_secret',
          apiUrlName: 'api_attendee_folkattendee_secret_column',
          helpText: 'Is this secret? Others cannot see if checked',
        },
        { dataField: 'role', helpText: "subject's relation" },
        { dataField: 'start', helpText: 'start time of the relationship' },
        { dataField: 'finish', helpText: 'end time of the relationship' },
        { dataField: 'file_path', helpText: '(saved on server)' },
        { dataField: 'infos.comment', helpText: 'special memo', editorType: 'dxTextArea', editorOptions: { autoResizeEnabled: true } },
        { dataField: 'file', helpText: 'Click to upload a new one' },
      ];
  const name = isFamily ? 'family' : 'relationship';
  return {
    allowUpdating: enabled,
    allowAdding: enabled,
    allowDeleting: enabled,
    texts: { confirmDeleteMessage: 'Are you sure to delete it? Instead, setting the "finish" date is usually enough!' },
    mode: 'popup' as const,
    popup: { showTitle: true, title: `editing ${name}` },
    form: { items: items.filter((item) => page.allowed(item.apiUrlName)) },
  };
};

// The grid has no editing options until the switch is first used.
const editingOption = computed(() => (page.state.switched ? { editing: editing(page.state.editing) } : {}));

const columnChooser = { enabled: true, mode: 'select' as const };
const loadPanel = { message: 'Uploading...', enabled: true };
const grouping = { autoExpandAll: true };

const onInitNewRow = (e: any) => {
  resetFileEdit();
  e.data.folk = { id: firstFolkId, category: props.categoryId };
  e.data.start = new Date().toLocaleDateString('sv'); // local date as yyyy-MM-dd
  e.data.display_order = isFamily ? 100 : 3000;
  e.component.option('editing.popup.title', `Add ${displayName} relationship`);
};

const onCellPrepared = (e: any) => {
  if (e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
};

const onEditingStart = (e: any) => {
  resetFileEdit();
  if (!e.data || typeof e.data !== 'object') return;
  e.component.beginUpdate();
  // some fields of one's own row are not editable, see onEditorPreparing()
  page.upload.editingSelf = !!e.data.attendee && e.data.attendee === page.attendeeId;
  const prefix = page.state.editing ? (e.data.id ? 'Editing: ' : 'Adding ') : 'Viewing: ';
  const folkType = e.data.folk.category ? 'circle' : 'family';
  e.component.option('editing.popup.title', `${prefix} relationship in ${e.data.folk.display_name} ${folkType}`);
  e.component.endUpdate();
};

const SELF_EDITABLE = ['start', 'finish', 'role', 'display_order', 'infos.comment'];

const onEditorPreparing = (e: any) => {
  if (page.upload.editingSelf) e.editorOptions.disabled = !SELF_EDITABLE.includes(e.name);
  // A new row only gets these if they are remembered as they are typed.
  if (e.parentType === 'dataRow' && (e.dataField === 'infos.comment' || e.dataField === 'infos.show_secret')) {
    const key = e.dataField === 'infos.comment' ? 'comment' : 'show_secret';
    e.editorOptions.onValueChanged = (args: any) => {
      e.setValue(args.value);
      page.upload.typed[key] = args.value;
    };
  }
};

const onRowInserted = (e: any) => e.component.refresh(); // for the attendee's name instead of the id

const onRowInserting = (e: any) => {
  e.data.infos = newFolkInfos(e.data, page.upload.typed, page.userAttendeeId);
  emit('schedulersChanged', e.data.attendee, e.data, false);
};

const onRowRemoving = (e: any) => emit('schedulersChanged', e.data.attendee, page.record.infos, true);

const onRowUpdating = (e: any) => {
  if (e.newData.infos) {
    completeFolkInfos(e.newData.infos, e.oldData.infos, page.userAttendeeId);
    merge2d(e.newData.infos, e.oldData.infos);
  }
  // the changed fields are only known here, not after the update
  emit('schedulersChanged', e.oldData.attendee, e.newData, false);
};

const handle = { refresh: () => grid.value?.instance?.refresh() };
const slot = isFamily ? 'family' : 'relationship';
page.grids[slot] = handle;
onBeforeUnmount(() => {
  if (page.grids[slot] === handle) delete page.grids[slot];
});
</script>
