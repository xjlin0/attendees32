<template>
  <div class="d-flex justify-content-between mb-3 align-items-center">
    <div class="d-flex">
      <h3>Rosters Table</h3>
    </div>
    <div v-if="endpoints.userCanWrite" class="d-flex">
      <a
        style="padding: 5px; text-decoration: none; height: 1.6rem;"
        role="button"
        class="btn btn-outline-success btn-sm add-attendee"
        title="add a new attendee"
        aria-label="+ Attendee"
        @click.prevent="addAttendeeModal?.open()"
      >
        <span class="fas fa-user-plus" aria-hidden="true"></span>
        Attendee
      </a>
    </div>
    <div v-else id="user-cannot-write">
      Editing forbidden
    </div>
  </div>

  <RostersFilterForm
    ref="filterForm"
    :endpoints="endpoints"
    :filter-data="filterData"
    @meets-changed="(selected) => grid?.onMeetsChanged(selected)"
    @reload="loadData()"
    @repaint="grid?.repaint()"
  />

  <RostersGrid
    ref="grid"
    :endpoints="endpoints"
    :filter-data="filterData"
    @open-enrollment="(row) => enrollmentDialog?.open(row)"
    @signature="(request) => signaturePopup?.open(request)"
    @reset-filters="resetFilters"
  />

  <AddAttendeeModal
    ref="addAttendeeModal"
    :endpoints="endpoints"
    :filter-data="filterData"
    :load-data="loadData"
    :get-highlighted-gathering="() => grid?.getHighlightedGathering()"
    :set-last-newcomer="(info) => grid?.setLastNewcomer(info)"
    :locate-attendee-in-grid="(attendee) => grid?.locateAttendeeInGrid(attendee)"
  />

  <SignaturePopup ref="signaturePopup" />

  <AttendingMeetsPopup
    ref="enrollmentDialog"
    :endpoints="endpoints"
    :filter-data="filterData"
    @row-changed="(row) => grid?.refreshRow(row)"
    @saved="loadData"
    @search="(name) => grid?.searchByText(name)"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import AddAttendeeModal from './components/AddAttendeeModal.vue';
import AttendingMeetsPopup from './components/AttendingMeetsPopup.vue';
import RostersFilterForm from './components/RostersFilterForm.vue';
import RostersGrid from './components/RostersGrid.vue';
import SignaturePopup from './components/SignaturePopup.vue';
import { endpointsFromDataset } from './composables/useEndpoints';
import { initialFilter } from './composables/rosterFilter';
import { loadGradeConverter } from './composables/useLookups';
import { useSmartPolling } from './composables/useSmartPolling';
import { FilterState } from './types';

const props = defineProps<{ dataset: Record<string, string> }>();

const utilities = (window as any).Attendees.utilities;
utilities.clearGridStatesInSessionStorage(utilities.datagridStorageKeys.rostersListView);

const endpoints = endpointsFromDataset(props.dataset);
loadGradeConverter();

const filterData = reactive<FilterState>(
  initialFilter((key) => utilities.accessItemFromSessionStorage(utilities.datagridStorageKeys.rostersListViewOpts, key)),
);

const filterForm = ref<InstanceType<typeof RostersFilterForm> | null>(null);
const grid = ref<InstanceType<typeof RostersGrid> | null>(null);
const addAttendeeModal = ref<InstanceType<typeof AddAttendeeModal> | null>(null);
const signaturePopup = ref<InstanceType<typeof SignaturePopup> | null>(null);
const enrollmentDialog = ref<InstanceType<typeof AttendingMeetsPopup> | null>(null);

const loadData = (targetAttendeeId?: any, targetGatheringId?: any) =>
  grid.value?.loadData(targetAttendeeId, targetGatheringId);

/** "Reset all settings": the grid cleared itself; now the filter, then what follows from it. */
const resetFilters = () => {
  filterForm.value?.reset();
  grid.value?.reset();
};

const polling = useSmartPolling(() => grid.value?.getInstance(), filterData);

onMounted(() => {
  enrollmentDialog.value?.preloadLookups();
  if (filterData.meets.length > 0) loadData();
  polling.startPolling();
});
onBeforeUnmount(() => polling.stopPolling());
</script>
