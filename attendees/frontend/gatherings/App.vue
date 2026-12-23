<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { DxButton } from 'devextreme-vue/button';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxSwitch } from 'devextreme-vue/switch';
import MeetWindowFilters from '../shared/MeetWindowFilters.vue';
import { request } from '../shared/http';
import {
  clearGridStatesInSessionStorage,
  datagridStorageKeys,
  setEditingEnabled,
} from '../shared/utilities';
import { responseText, toQueryDate, type Meet } from '../shared/occasionLogic';
import { centeredNotify } from '../shared/occasionUi';
import GatheringsGrid from './components/GatheringsGrid.vue';

const props = defineProps<{ dataset: Record<string, string> }>();

const VALIDATION_GROUP = 'gatheringFilters';
const STORAGE_KEY = datagridStorageKeys.gatheringsListViewOpts;
const canWrite = props.dataset.userCanWrite === 'true';
const endpoints = {
  gatherings: props.dataset.gatheringsEndpoint,
  meetsById: props.dataset.meetsEndpointById,
  contentTypeModels: props.dataset.contentTypeModelsEndpoint,
};

// Remove the saved search text, keeping the column arrangement.
clearGridStatesInSessionStorage(datagridStorageKeys.gatheringsListView);
setEditingEnabled(false);

const filterByDate = ref(true);
const editing = ref(false);
const generateDisabled = ref(true);
const filtersRef = shallowRef<InstanceType<typeof MeetWindowFilters> | null>(null);
const gridRef = shallowRef<InstanceType<typeof GatheringsGrid> | null>(null);
const filters = computed(() => filtersRef.value!);

const gridFilters = {
  meets: () => filtersRef.value?.meets() ?? [],
  from: () => filtersRef.value?.from() ?? null,
  till: () => filtersRef.value?.till() ?? null,
  meetById: (id: number): Meet | undefined => filtersRef.value?.meetById(id),
  meetBySlug: (slug: string): Meet | undefined => filtersRef.value?.meetBySlug(slug),
};

const readyToGenerate = (): boolean => {
  const from = filters.value.from();
  const till = filters.value.till();
  return Boolean(
    filters.value.ruleCount() &&
      filters.value.validate() &&
      from &&
      till &&
      till > from &&
      filters.value.meets().length === 1 &&
      filters.value.duration() > 0,
  );
};

const updateGenerateButton = () => {
  if (canWrite) generateDisabled.value = !readyToGenerate();
};

const onFiltersDateChanged = () => {
  updateGenerateButton();
  if (filters.value.meets().length) gridRef.value?.refresh();
};

const onMeetsChanged = (meets: string[]) => {
  generateDisabled.value = true;
  if (!meets.length) return;
  gridRef.value?.refresh();
  if (meets.length === 1 && filters.value.ruleCount() && editing.value && filters.value.duration() > 0) {
    generateDisabled.value = false;
  }
};

const onEditingChanged = (e: any) => {
  editing.value = e.value;
  setEditingEnabled(e.value);
  gridRef.value?.setEditing(e.value);
  generateDisabled.value = e.value ? !readyToGenerate() : true;
};

const resetFilters = () => {
  window.sessionStorage.removeItem(STORAGE_KEY);
  filters.value.clearMeets();
  filters.value.resetWindow();
};

const generate = async () => {
  if (!filters.value.validate()) return;
  if (!window.confirm('Are you sure to auto generate all gatherings of the chosen meet between the filtered date?')) {
    return;
  }
  const params: Record<string, any> = {
    begin: toQueryDate(filters.value.from()),
    end: toQueryDate(filters.value.till()),
  };
  const ruleCount = filters.value.ruleCount();
  if (ruleCount && ruleCount < 2) params.duration = filters.value.duration();
  const meets = filters.value.meets();
  if (!(params.begin && params.end && filters.value.validate() && meets.length === 1)) {
    centeredNotify(
      "Can't generate, Please select one single meet with duration, and Filter 'till' earlier than filter 'from'",
      'error',
      2000,
    );
    return;
  }
  params.meet_slug = meets[0];
  try {
    const result: any = await request(props.dataset.seriesGatheringsEndpoint, { method: 'POST', json: params });
    centeredNotify(
      `Batch processed, ${result.number_created} successfully created between ${new Date(result.begin).toLocaleString()} & ${new Date(result.end).toLocaleString()}`,
      'success',
      3000,
    );
  } catch (error) {
    centeredNotify(responseText(error), 'error', 5000);
  } finally {
    gridRef.value?.refresh(); // some gatherings may have been generated even on errors
  }
};

onMounted(() => {
  // The required mark on the empty meets box shows from the start.
  filtersRef.value?.validate();
  // The browser suites select every meet through this.
  const attendees = ((window as any).Attendees ||= {});
  attendees.gatherings = { selectAllMeets: () => filtersRef.value?.selectAllMeets() };
});
</script>

<template>
  <div class="gathering-container">
    <div class="d-flex justify-content-between">
      <div class="d-flex">
        <h3>Gathering list</h3>
      </div>
      <div>
        <DxCheckBox
          id="custom-control-filter-meets-checkbox"
          v-model:value="filterByDate"
          text="Filter meets by date/time"
          hint="When checked, the dropdown list of Meets will be filtered based on the From/Till date&time"
        />
      </div>
      <template v-if="canWrite">
        <DxSwitch
          id="custom-control-edit-switch"
          :value="false"
          switched-off-text="Editing disabled"
          switched-on-text="Editing enabled"
          hint="Toggle Editing mode"
          width="18%"
          height="110%"
          :on-value-changed="onEditingChanged"
        />
        <div class="d-flex">
          <DxButton
            id="generate-gatherings"
            :disabled="generateDisabled"
            text="Generate Gatherings"
            height="1.5rem"
            hint="Disabled when multiple meets selected or no duration filled"
            :on-click="generate"
          />
        </div>
      </template>
      <div v-else id="user-cannot-write">Editing forbidden</div>
    </div>

    <MeetWindowFilters
      ref="filtersRef"
      :storage-key="STORAGE_KEY"
      :validation-group="VALIDATION_GROUP"
      :meets-endpoint="dataset.meetsEndpointBySlug"
      model="gathering"
      :filter-by-date="filterByDate"
      till-label="Till(exclude)"
      from-help="required to generate gatherings"
      till-help="required to generate gatherings"
      meets-help="Select single one to view/generate gatherings, or multiple one to view"
      :duration-disabled="!canWrite"
      @from-changed="onFiltersDateChanged"
      @till-changed="onFiltersDateChanged"
      @meets-changed="onMeetsChanged"
    />

    <GatheringsGrid ref="gridRef" :endpoints="endpoints" :filters="gridFilters" @reset-filters="resetFilters" />
  </div>
</template>
