<template>
  <DxPopup
    id="attendingmeets-editor-popup"
    v-model:visible="visible"
    :title="title"
    :width="width"
    :height="height"
    :full-screen="false"
    :animation="null"
    :wrapper-attr="WRAPPER_ATTR"
    :show-close-button="true"
    :drag-enabled="dragEnabled"
    @showing="setEditing(true)"
    @hiding="setEditing(false)"
  >
    <DxToolbarItem toolbar="top" location="after" widget="dxButton" :options="endButton" />
    <DxToolbarItem toolbar="top" location="after" widget="dxButton" :options="saveButton" />
    <div>
      <template v-if="attendee">
        <div v-if="meetChoices.length > 1" class="attendingmeets-top-meet-bar d-flex align-items-center mb-3 p-2 bg-light rounded border">
          <label class="form-label mb-0 me-2 fw-semibold text-secondary text-nowrap" for="attendingmeets-meet-select">
            <i class="fas fa-calendar-alt me-1"></i>Meet:
          </label>
          <select
            id="attendingmeets-meet-select"
            class="form-select form-select-sm attendingmeets-meet-dropdown flex-grow-1"
            :value="String(meetId)"
            @change="(e) => showMeet((e.target as HTMLSelectElement).value)"
          >
            <option v-for="meet in meetChoices" :key="meet.id" :value="String(meet.id)">{{ meet.display_name }}</option>
          </select>
        </div>
        <div class="attendingmeets-content-area">
          <DxTabPanel
            v-if="forms.length > 1"
            :key="generation"
            :items="forms"
            width="100%"
            :selected-index="0"
            :defer-rendering="false"
            :loop="false"
            :animation-enabled="true"
            :swipe-enabled="false"
            @selection-changed="(e) => (activeIndex = e.component.option('selectedIndex'))"
          >
            <template #item="{ data: tab }">
              <AttendingMeetForm
                :form-data="tab.formData"
                :items="tab.items"
                :col-count="colCount"
                :attendee="attendee"
                @ready="(form) => (instances[tab.index] = form)"
                @search="searchSibling"
              />
            </template>
          </DxTabPanel>
          <AttendingMeetForm
            v-else-if="forms.length === 1"
            :key="`form-${generation}`"
            :form-data="forms[0].formData"
            :items="forms[0].items"
            :col-count="colCount"
            :attendee="attendee"
            @ready="(form) => (instances[0] = form)"
            @search="searchSibling"
          />
        </div>
      </template>
    </div>
  </DxPopup>
</template>

<script setup lang="ts">
/**
 * "<name> enrollment": the attendee's attendingmeets for the page's meets (a meet dropdown when there
 * are several, tabs when a meet has more than one), or a prefilled new one. Save and End go to the
 * attendingmeet API; the grid row follows.
 */
import { computed, ref, shallowRef } from 'vue';
import { DxPopup, DxToolbarItem } from 'devextreme-vue/popup';
import { DxTabPanel } from 'devextreme-vue/tab-panel';
import notify from 'devextreme/ui/notify';
import AttendingMeetForm from './AttendingMeetForm.vue';
import { Endpoints, FilterState } from '../types';
import {
  applySavedEnrollment,
  defaultEnrollment,
  enrollmentChoices,
  enrollmentFormData,
  enrollmentFormItems,
  enrollmentPayload,
  enrollmentTabTitle,
  enrollmentsOfMeet,
  enrollmentsOfMeets,
  findEnrollment,
  pageMeets,
  selectedMeetIds,
} from '../composables/attendingMeets';
import { useAttendingMeets } from '../composables/useAttendingMeets';
import { WARNING_NOTIFY_TIME, meetsInfoMap, meetsMap } from '../composables/useLookups';

const props = defineProps<{ endpoints: Endpoints; filterData: FilterState }>();
const emit = defineEmits<{
  /** the row object was changed */
  (e: 'row-changed', row: any): void;
  (e: 'saved', attendeeId: any): void;
  (e: 'search', name: string): void;
}>();

const api = useAttendingMeets(props.endpoints);
const WRAPPER_ATTR = { class: 'attendingmeets-popup-wrapper' };

const visible = ref(false);
const title = ref('');
const width = ref('70%');
const height = ref('70%');
const colCount = ref(2);
const dragEnabled = ref(true);

const attendee = shallowRef<any>(null);
const meetChoices = shallowRef<any[]>([]);
const meetId = ref<any>(null);
const enrollments = shallowRef<any[]>([]);
const forms = shallowRef<any[]>([]);
const generation = ref(0);
const activeIndex = ref(0);
let rawEnrollments: any[] = [];
let instances: any[] = [];

const setEditing = (editing: boolean) => {
  if ((window as any).Attendees?.utilities) (window as any).Attendees.utilities.editingEnabled = editing;
};

const hasEnrollment = computed(() => enrollments.value.length > 0);
const isNewEnrollment = computed(() => {
  const first = enrollments.value[0];
  return !!first && (first.isNew || !first.id);
});

const newEnrollment = (id: any) =>
  defaultEnrollment({
    meetId: id,
    lookups: api.lookups,
    meetsById: meetsMap,
    filterData: props.filterData,
    scheduledCategory: props.endpoints.scheduledCategory,
    attendingId: attendee.value?.attending_id || attendee.value?.attending || rawEnrollments[0]?.attending,
  });

const show = (list: any[]) => {
  instances = [];
  activeIndex.value = 0;
  enrollments.value = list;
  const isMobile = window.innerWidth < 768;
  forms.value = list.map((am, index) => ({
    index,
    title: enrollmentTabTitle(am, api.meetNames),
    formData: enrollmentFormData(am),
    items: enrollmentFormItems(
      enrollmentChoices(props.filterData.meets, api.lookups, am),
      {
        id: am.attending,
        attending_label: am.attending__attendee || (attendee.value ? attendee.value.attendee_name : `Attending #${am.attending}`),
      },
      isMobile,
    ),
  }));
  generation.value += 1;
};

/** Multi-meet: the dropdown's meet. */
const showMeet = (id: any) => {
  meetId.value = id;
  const matched = enrollmentsOfMeet(rawEnrollments, id);
  show(matched.length ? matched : [newEnrollment(id)]);
};

const open = async (row: any) => {
  attendee.value = null;
  await api.preloadLookups();
  try {
    rawEnrollments = await api.loadEnrollments(row.attendee_id);
  } catch (err: any) {
    notify(`Error loading enrollments: ${err.message}`, 'error', WARNING_NOTIFY_TIME);
    return;
  }
  await api.ensureAttendingId(row, rawEnrollments);
  attendee.value = row;

  const isMobile = window.innerWidth < 768;
  title.value = `${row.attendee_name} enrollment`;
  width.value = isMobile ? '92%' : '70%';
  height.value = isMobile ? 'auto' : '70%';
  colCount.value = isMobile ? 1 : 2;
  dragEnabled.value = !isMobile;

  const choices = pageMeets(props.filterData.meets, api.lookups.meets, meetsMap, meetsInfoMap);
  meetChoices.value = choices;
  if (choices.length > 1) {
    const enrolled = choices.find((meet) => enrollmentsOfMeet(rawEnrollments, meet.id).length);
    showMeet((enrolled || choices[0]).id);
  } else {
    const allowed = selectedMeetIds(props.filterData.meets, api.lookups.meets);
    const matched = enrollmentsOfMeets(rawEnrollments, allowed);
    show(matched.length ? matched : [newEnrollment(allowed.size ? Array.from(allowed)[0] : (choices[0]?.id ?? null))]);
  }
  visible.value = true;
};

const save = async () => {
  const row = attendee.value;
  const am = enrollments.value[activeIndex.value];
  const form = instances[activeIndex.value];
  if (!row || !am || !form) return;
  if (!form.validate().isValid) {
    notify('Please check required fields', 'warning', WARNING_NOTIFY_TIME);
    return;
  }

  const formData = form.option('formData');
  const isNew = !am.id || am.isNew;
  const attendingId = formData.attending || am.attending || (await api.ensureAttendingId(row, rawEnrollments));
  const payload = enrollmentPayload(formData, am, attendingId);

  try {
    const saved = await api.saveEnrollment(am, row.attendee_id, payload);
    if (isNew && saved && saved.id) {
      am.id = saved.id;
      am.isNew = false;
    }
    applySavedEnrollment(row, saved, am, formData, payload);
    emit('row-changed', row);
    notify(
      { message: `${isNew ? 'Create' : 'Update'} attendingmeet success`, position: { my: 'center', at: 'center', of: window as any } },
      'success',
      2000,
    );
    visible.value = false;
    emit('saved', row.attendee_id);
  } catch (err: any) {
    console.error('Error saving attendingmeet:', err);
    notify(`Save failed: ${err.message}`, 'error', WARNING_NOTIFY_TIME);
  }
};

const end = async () => {
  const row = attendee.value;
  const am = enrollments.value[activeIndex.value];
  if (!row || !am || !am.id || am.isNew) return;
  const finish = new Date().toISOString();

  try {
    await api.finishEnrollment(am, row.attendee_id, finish);
    if (row.attendingmeets) {
      const index = findEnrollment(row, am.id, Number(am.meet));
      if (index >= 0) row.attendingmeets[index].finish = finish;
      emit('row-changed', row);
    }
    notify(
      { message: 'Enrollment ended successfully', position: { my: 'center', at: 'center', of: window as any } },
      'success',
      2000,
    );
    visible.value = false;
    emit('saved', row.attendee_id);
  } catch (err: any) {
    console.error('Error ending attendingmeet:', err);
    notify(err.message || 'Error ending attendingmeet', 'error', WARNING_NOTIFY_TIME);
  }
};

const searchSibling = (name: string) => {
  visible.value = false;
  if (name) emit('search', name);
};

const endButton = computed(() => ({
  text: 'End',
  type: 'danger',
  icon: 'trash',
  stylingMode: 'contained',
  visible: hasEnrollment.value && !isNewEnrollment.value,
  onClick: end,
}));

const saveButton = computed(() => ({
  text: 'Save',
  type: 'success',
  icon: 'save',
  stylingMode: 'contained',
  visible: hasEnrollment.value,
  onClick: save,
}));

defineExpose({ open, preloadLookups: api.preloadLookups });
</script>
