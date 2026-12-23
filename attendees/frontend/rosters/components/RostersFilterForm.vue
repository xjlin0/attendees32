<template>
  <DxForm
    id="rosters-filter-form-container"
    ref="formRef"
    :form-data="filterData"
    :col-count="24"
    :col-count-by-screen="COL_COUNT_BY_SCREEN"
    @field-data-changed="onFieldDataChanged"
  >
    <DxItem data-field="startDate" editor-type="dxDateBox" :col-span="5" :label="LABELS.from" :editor-options="startDateOptions" />
    <DxItem data-field="endDate" editor-type="dxDateBox" :col-span="5" :label="LABELS.to" :editor-options="endDateOptions" />
    <DxItem
      data-field="meets"
      editor-type="dxTagBox"
      :col-span="showKidFields ? 10 : 12"
      css-class="filter-item-meets"
      :label="LABELS.meets"
      :help-text="scheduleText"
      :editor-options="meetsOptions"
    />
    <DxItem data-field="showPhotos" name="showPhotos" editor-type="dxCheckBox" :col-span="2" css-class="filter-item-checkbox" :label="LABELS.photo" />
    <DxItem
      data-field="showSiblings"
      name="showSiblings"
      editor-type="dxCheckBox"
      :col-span="2"
      css-class="filter-item-checkbox"
      :label="LABELS.siblings"
      :visible="showKidFields"
    />
  </DxForm>
</template>

<script setup lang="ts">
/**
 * From/To, meets, photo and sibling switches. Changes are remembered in sessionStorage; the page reacts
 * through the events.
 */
import { computed, ref } from 'vue';
import { DxForm, DxItem } from 'devextreme-vue/form';
// the items name their editors, so each editor's widget has to be registered
import 'devextreme/ui/check_box';
import 'devextreme/ui/date_box';
import 'devextreme/ui/tag_box';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import notify from 'devextreme/ui/notify';
import { Endpoints, FilterState } from '../types';
import {
  addMonths,
  checkDateRange,
  hasKidMeet,
  isValidDate,
  meetScheduleHelpText,
  rangeTooLongMessage,
  resetFilterValues,
} from '../composables/rosterFilter';
import { meetsInfoMap, meetsMap } from '../composables/useLookups';

const props = defineProps<{ endpoints: Endpoints; filterData: FilterState }>();
const emit = defineEmits<{
  (e: 'meets-changed', selected: string[]): void;
  (e: 'reload'): void;
  (e: 'repaint'): void;
}>();

const formRef = ref<any>(null);
const editor = (field: string) => formRef.value?.instance?.getEditor(field);

const remember = (key: string, value: unknown) => {
  const utilities = (window as any).Attendees.utilities;
  utilities.accessItemFromSessionStorage(utilities.datagridStorageKeys.rostersListViewOpts, key, value);
};

const showKidFields = computed(() => hasKidMeet(props.filterData.meets, meetsMap));
const scheduleText = computed(() =>
  meetScheduleHelpText(props.filterData.meets, meetsMap, (window as any).Attendees?.utilities?.timeRules, navigator.language));

// ---- meets ---------------------------------------------------------------------------------------
const registerMeet = (meet: any) => {
  if (meet.id !== undefined) {
    meetsInfoMap.set(meet.id, meet.display_name);
    meetsInfoMap.set(String(meet.id), meet.display_name);
    meetsMap.set(meet.id, meet);
    meetsMap.set(String(meet.id), meet);
  }
  if (meet.slug) {
    meetsInfoMap.set(meet.slug, meet.display_name);
    meetsMap.set(meet.slug, meet);
  }
};

/** Meets grouped by assembly that have attendances in the date range. */
const meetsDataSource = new DataSource({
  store: new CustomStore({
    key: 'slug',
    byKey: (key: string) => meetsMap.get(key) || { slug: key, display_name: meetsInfoMap.get(key) || key },
    load: async () => {
      const params = new URLSearchParams({ take: '9999', grouping: 'assembly_name', model: 'attendance' });
      if (isValidDate(props.filterData.startDate)) params.set('start', new Date(props.filterData.startDate as Date).toISOString());
      if (isValidDate(props.filterData.endDate)) params.set('finish', new Date(props.filterData.endDate as Date).toISOString());
      const response = await fetch(`${props.endpoints.meets}?${params.toString()}`);
      if (!response.ok) throw new Error('Failed to load meets');
      const json = await response.json();
      const groups = json.data || json.results || json;
      (Array.isArray(groups) ? groups : []).forEach((group: any) => {
        if (Array.isArray(group.items)) group.items.forEach(registerMeet);
        else registerMeet(group);
      });
      return groups;
    },
  }),
});

// ---- editor options (constants: a new object would make DevExtreme rebuild the editor) ----------
const COL_COUNT_BY_SCREEN = { xs: 1, sm: 2, md: 4, lg: 24 };
const LABELS = {
  from: { text: 'From' },
  to: { text: 'To' },
  meets: { text: 'Meets' },
  photo: { text: 'Photo' },
  siblings: { text: 'Siblings' },
};

const DATE_OPTIONS = { type: 'datetime', displayFormat: 'shortDateShortTime', showClearButton: true };
const startDateOptions = { ...DATE_OPTIONS };

const extendRangeByAMonth = () => {
  const start = editor('startDate')?.option('value') || props.filterData.startDate;
  const end = editor('endDate')?.option('value') || props.filterData.endDate;
  const base = isValidDate(end) ? end : isValidDate(start) ? start : new Date();
  const newEnd = addMonths(base, 1);
  if (start && newEnd) {
    const tooLong = rangeTooLongMessage(start, newEnd);
    if (tooLong) {
      notify({ message: tooLong, type: 'warning', displayTime: 4500 });
      return;
    }
  }
  editor('endDate')?.option('value', newEnd);
};

const endDateOptions = {
  ...DATE_OPTIONS,
  buttons: [
    'clear',
    'dropDown',
    {
      name: 'fastForwardMonth',
      location: 'after',
      options: {
        icon: 'fas fa-forward',
        stylingMode: 'text',
        hint: 'extend range by 1 month',
        elementAttr: {
          title: 'extend range by 1 month',
          'aria-label': 'extend range by 1 month',
          class: 'btn-extend-range-month',
        },
        onClick: extendRangeByAMonth,
      },
    },
  ],
};

const meetsOptions = {
  showDropDownButton: true,
  openOnFieldClick: true,
  searchEnabled: true,
  searchExpr: ['display_name', 'slug'],
  searchMode: 'contains',
  minSearchLength: 0,
  grouped: true,
  displayExpr: 'display_name',
  valueExpr: 'slug',
  placeholder: 'Select Meets...',
  showClearButton: true,
  dataSource: meetsDataSource,
};

// ---- changes -------------------------------------------------------------------------------------
const setError = (field: string, message: string | null) => {
  const dateBox = editor(field);
  if (!dateBox) return;
  if (message) dateBox.option({ isValid: false, validationError: { message } });
  else if (dateBox.option('isValid') === false) dateBox.option({ isValid: true, validationError: null });
};

const onDateChanged = (field: 'startDate' | 'endDate', value: any) => {
  // which meets are offered depends on the range
  meetsDataSource.reload();
  remember(field === 'startDate' ? 'filterFromString' : 'filterTillString', isValidDate(value) ? new Date(value).toJSON() : null);

  const start = editor('startDate') ? editor('startDate').option('value') : props.filterData.startDate;
  const end = editor('endDate') ? editor('endDate').option('value') : props.filterData.endDate;
  const check = checkDateRange(start, end);
  setError('startDate', check.startError);
  setError('endDate', check.endError);
  if (check.warning) {
    notify({ message: check.warning.message, type: 'warning', displayTime: check.warning.displayTime });
    return false;
  }
  return true;
};

const onFieldDataChanged = (e: any) => {
  const field = e.dataField as string;
  (props.filterData as any)[field] = e.value;

  if (field === 'startDate' || field === 'endDate') {
    if (onDateChanged(field, e.value)) emit('reload');
  } else if (field === 'meets') {
    const selected = e.value || [];
    emit('meets-changed', selected);
    remember('selectedMeetSlugs', selected);
    emit('reload');
  } else if (field === 'showPhotos' || field === 'showSiblings') {
    remember(field, !!e.value);
    emit('repaint');
  }
};

/** The filter part of "reset all settings". */
const reset = () => {
  const values = resetFilterValues();
  Object.assign(props.filterData, values);
  editor('startDate')?.option({ value: values.startDate, isValid: true, validationError: null });
  editor('endDate')?.option({ value: values.endDate, isValid: true, validationError: null });
  editor('showPhotos')?.option('value', false);
  editor('showSiblings')?.option('value', true);
  editor('meets')?.option('value', values.meets);
};

defineExpose({ reset });
</script>
