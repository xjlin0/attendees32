<!-- "Attending Meet list": who is enrolled in which activity (/persons/attendingmeets/). -->
<template>
  <div class="d-flex justify-content-between">
    <div class="d-flex">
      <h3>Attending Meet list</h3>
    </div>
    <div>
      <DxCheckBox
        :element-attr="FILTER_CHECKBOX_ATTR"
        :value="filters.filterMeetsByDate.value"
        hint="When checked, the dropdown list of Meets will be filtered based on the From/Till date&amp;time"
        text="Filter meets by date/time"
        @value-changed="onFilterCheckbox"
      />
    </div>
    <template v-if="userCanWrite">
      <DxSwitch
        :element-attr="EDIT_SWITCH_ATTR"
        :value="editingEnabled"
        switched-off-text="Editing disabled"
        switched-on-text="Editing enabled"
        hint="Toggle Editing mode"
        width="18%"
        height="110%"
        @value-changed="onEditSwitch"
      />
      <div class="d-flex">
        <a
          target="_blank"
          style="padding: 5px; text-decoration: none; height: 1.6rem;"
          role="button"
          class="btn btn-sm add-attendee"
          :class="attendeeHref ? 'btn-outline-success' : 'btn-outline-secondary'"
          :href="attendeeHref"
          title="add a new attendee without assigning families in a new tab"
          aria-label="+ Attendee"
        >
          <span class="fas fa-user-plus" aria-hidden="true"></span>
          Attendee
        </a>
      </div>
    </template>
    <div v-else id="user-cannot-write">Editing forbidden</div>
  </div>

  <FilterForm ref="form" :filters="filters" />

  <EnrollmentGrid
    ref="grid"
    :data-source="enrollments.dataSource"
    :columns="enrollments.columns"
    :grade-name="enrollments.gradeName"
    :editing-enabled="editingEnabled"
    :can-merge="canMerge"
    :meets="filters.meets.value"
    :rules="filters.rules.value"
    @merge="onMerge"
    @reset="filters.reset()"
  />

  <AttendeeMerge ref="merge" :grades="grades" @merged="onMerged" />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxSwitch } from 'devextreme-vue/switch';
import AttendeeMerge from '../shared/AttendeeMerge.vue';
import { gradesFromPage } from '../shared/mergeLogic';
import { clearGridStatesInSessionStorage, datagridStorageKeys, setEditingEnabled } from '../shared/utilities';
import FilterForm from './components/FilterForm.vue';
import EnrollmentGrid from './components/EnrollmentGrid.vue';
import { useFilters } from './composables/useFilters';
import { useEnrollments } from './composables/useEnrollments';
import { newAttendeeHref } from './logic';
import type { Dataset } from './types';

const props = defineProps<{ dataset: Dataset }>();

const userCanWrite = props.dataset.userCanWrite === 'true';
const canMerge = Boolean(props.dataset.canMerge);
const grades = gradesFromPage();
const FILTER_CHECKBOX_ATTR = { id: 'custom-control-filter-meets-checkbox' };
const EDIT_SWITCH_ATTR = { id: 'custom-control-edit-switch' };

// Forget the last search; column widths, sorting and the rest stay.
clearGridStatesInSessionStorage(datagridStorageKeys.datagridAttendingmeetsListView);

const form = ref<InstanceType<typeof FilterForm>>();
const grid = ref<InstanceType<typeof EnrollmentGrid>>();
const merge = ref<InstanceType<typeof AttendeeMerge>>();
const editingEnabled = ref(false);

const filters = useFilters(props.dataset, {
  refreshGrid: () => grid.value?.refresh(),
  validate: () => form.value?.validate(),
});
const enrollments = useEnrollments(props.dataset, filters, grades, () => grid.value?.pageSize());

const attendeeHref = computed(() =>
  editingEnabled.value ? newAttendeeHref(filters.meets.value, filters.rules.value) : undefined,
);

function onFilterCheckbox(e: { value?: boolean | null }) {
  const checked = Boolean(e.value);
  if (checked !== filters.filterMeetsByDate.value) filters.setFilterMeetsByDate(checked);
}

function onEditSwitch(e: { value?: boolean }) {
  editingEnabled.value = Boolean(e.value);
  setEditingEnabled(editingEnabled.value);
}

const onMerge = (oneId: string, otherId: string) => merge.value?.confirm(oneId, otherId);

function onMerged() {
  grid.value?.clearSelection();
  grid.value?.refresh();
  merge.value?.notify('Merged into one record', 'success');
}
</script>
