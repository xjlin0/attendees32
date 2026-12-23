<!-- Education, status or notes of the person: dated records with a category and a comment. -->
<template>
  <DxDataGrid
    :id="`${type}-past-datagrid-container`"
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
    width="100%"
    :grouping="grouping"
    @init-new-row="onInitNewRow"
    @row-inserting="onRowInserting"
    @row-inserted="onRowInserted"
    @row-updating="onRowUpdating"
    @row-removed="onRowRemoved"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { isSecretFor, newPastInfos, updatedPastInfos } from '../logic/infos';
import { DIGITS_AND_DASHES, PARTIAL_DATE_MESSAGE } from '../logic/rules';
import { toast, type Page } from '../page';
import { categoryStore, pastStore, type PastType } from '../stores/records';

const props = defineProps<{ page: Page; type: PastType }>();
/** A status of a category that also has an "add" button on the form hides or restores that button. */
const emit = defineEmits<{ pastButton: [categoryId: number, visible: boolean] }>();

const page = props.page;
const grid = ref<any>(null);

const hasButton = (category: number) => props.type === 'status' && page.pastCategories.has(category);

const dataSource = {
  store: pastStore(page, props.type, (pasts) => {
    pasts.filter((past) => hasButton(past.category)).forEach((past) => emit('pastButton', past.category, false));
  }),
};

const allColumns: Record<string, any> = {
  category: {
    validationRules: [{ type: 'required' }],
    lookup: {
      valueExpr: 'id',
      displayExpr: 'display_name',
      dataSource: { store: categoryStore(page, props.type) },
    },
  },
  display_name: props.type === 'note' ? { caption: 'Title' } : {},
  'infos.show_secret': {
    apiUrlName: 'api_attendee_folkattendee_secret_column',
    caption: 'Secret?',
    width: '18%',
    calculateCellValue: (row: any) => isSecretFor(row.infos, page.userAttendeeId),
    dataType: 'boolean',
  },
  'infos.comment': { caption: 'Comment', dataType: 'string', width: '32%' },
  when: {
    ...(props.type === 'education' ? { caption: 'Start' } : {}),
    format: 'yyyy-MM-dd',
    hint: 'enter 1800 if year unknown',
    placeholder: 'YYYY-MM-DD',
    validationRules: [{ type: 'pattern', pattern: DIGITS_AND_DASHES, message: PARTIAL_DATE_MESSAGE }],
    editorOptions: { title: 'Month & day is optional, enter 1800 if year unknown', showClearButton: true },
  },
  finish: { dataType: 'date' },
};

const columns = Object.entries(allColumns)
  .filter(([field, column]) => (field !== 'finish' || props.type === 'education') && page.allowed(column.apiUrlName))
  .map(([dataField, column]) => ({ dataField, ...column }));

const noteForm = {
  items: [
    { dataField: 'category' },
    { dataField: 'display_name' },
    { dataField: 'infos.show_secret', apiUrlName: 'api_attendee_folkattendee_secret_column' },
    { dataField: 'when' },
    { dataField: 'infos.comment', editorType: 'dxTextArea', colSpan: 2, editorOptions: { autoResizeEnabled: true } },
  ].filter((item) => page.allowed(item.apiUrlName)),
};

/** Education and status are edited in the cells; notes in a popup. */
const editing = (enabled: boolean) => ({
  mode: 'cell' as 'cell' | 'popup',
  allowUpdating: enabled,
  allowAdding: enabled,
  allowDeleting: enabled,
  texts: { confirmDeleteMessage: 'Are you sure to delete it? Instead, setting the "finish" date is usually enough!' },
  ...(props.type === 'note'
    ? {
        mode: 'popup' as const,
        popup: { showTitle: true, showCloseButton: true, title: 'Editing note of Attendee' },
        form: noteForm,
      }
    : {}),
});

const editingOption = computed(() => (page.state.switched ? { editing: editing(page.state.editing) } : {}));

const columnChooser = { enabled: true, mode: 'select' as const };
const loadPanel = { message: 'Fetching...', enabled: true };
const grouping = { autoExpandAll: true };

const onInitNewRow = () =>
  toast(`Let's create a ${props.type}, click away or hit Enter to save. Hit Esc to quit without save`, 'info', 3000);

const onRowInserting = (e: any) => {
  e.data.infos = newPastInfos(e.data.infos, page.userAttendeeId);
};

const onRowInserted = (e: any) => {
  if (hasButton(e.data.category)) emit('pastButton', e.data.category, false);
};

const onRowRemoved = (e: any) => {
  if (hasButton(e.data.category)) emit('pastButton', e.data.category, true);
};

const onRowUpdating = (e: any) => {
  if (e.newData.infos) e.newData.infos = updatedPastInfos(e.newData.infos, e.oldData.infos, page.userAttendeeId);
};

const handle = { refresh: () => grid.value?.instance?.refresh() };
page.grids[props.type] = handle;
onBeforeUnmount(() => {
  if (page.grids[props.type] === handle) delete page.grids[props.type];
});
</script>
