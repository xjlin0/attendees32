<script setup lang="ts">
/** Attendances of an assembly between two dates, for the chosen meets and characters. */
import { computed, ref, watch } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { DxDateBox } from 'devextreme-vue/date-box';
import CustomStore from 'devextreme/data/custom_store';
import { debounce } from '../shared/utilities';
import FilterTagBox from '../shared/assembly/FilterTagBox.vue';
import { attendancesUrl, defaultDateRange, fetchForGrid, readOptions } from '../shared/assembly/filters';
import { attendancesColumns } from './columns';

const props = defineProps<{ dataset: DOMStringMap }>();

const meets = readOptions('organization-available-meets');
const characters = readOptions('organization-available-characters');
const chosenMeets = ref<string[]>([]);
const chosenCharacters = ref<string[]>(characters.map((c) => c.slug));
const range = defaultDateRange();
const start = ref<Date | null>(range.start);
const finish = ref<Date | null>(range.finish);
const url = ref<string | null>(null);

const dataSource = computed(() => {
  const current = url.value;
  return current ? new CustomStore({ load: () => fetchForGrid(current) }) : null;
});

const fetchAttendances = debounce(250, () => {
  url.value = attendancesUrl(
    props.dataset.attendancesEndpoint!,
    chosenMeets.value,
    chosenCharacters.value,
    start.value,
    finish.value,
  );
});
watch([chosenMeets, chosenCharacters, start, finish], fetchAttendances);

// Kept out of the template: a new object on a re-render would reset what the user set on the grid.
const columns = attendancesColumns(
  {
    gatherings: props.dataset.gatheringsEndpoint!,
    attendings: props.dataset.attendingsEndpoint!,
    teams: props.dataset.teamsEndpoint!,
    characters: props.dataset.charactersEndpoint!,
    categories: props.dataset.categoriesEndpoint!,
  },
  () => chosenMeets.value,
  () => chosenCharacters.value,
);
const options = {
  filterRow: { visible: true },
  searchPanel: { visible: true },
  loadPanel: { enabled: true, message: 'Fetching...' },
  grouping: { autoExpandAll: true },
  groupPanel: { visible: 'auto' as const },
  columnChooser: { enabled: true, mode: 'select' as const },
};
const timezoneTitle = `Shown in ${props.dataset.timezoneName} timezone`;
const startAttr = { name: 'start', 'aria-label': 'Filter from:' };
const finishAttr = { name: 'finish', 'aria-label': 'Filter till (excluded):' };
const DATE_FORMAT = 'MM/dd/yyyy hh:mm a';
</script>

<template>
  <h3>Attendance of activities by dates (DRF return 20 unless sending take=nnn)</h3>

  <form class="d-flex flex-wrap attendances-filter" @submit.prevent>
    <div class="form-group col-3" :title="timezoneTitle">
      <label class="control-label" for="filter-start-date">Filter from:</label>
      <DxDateBox
        id="filter-start-date"
        v-model:value="start"
        class="date datetimepickers filter-start-date"
        type="datetime"
        :display-format="DATE_FORMAT"
        :input-attr="startAttr"
      />
    </div>

    <div class="form-group col-3" :title="timezoneTitle">
      <label class="control-label" for="filter-finish-date">Filter till (excluded):</label>
      <DxDateBox
        id="filter-finish-date"
        v-model:value="finish"
        class="date datetimepickers filter-finish-date"
        type="datetime"
        :display-format="DATE_FORMAT"
        :input-attr="finishAttr"
      />
    </div>

    <FilterTagBox
      id="filter-meets"
      v-model="chosenMeets"
      class="col-6 filter-meets-group"
      label="Select activities(meets):"
      placeholder="Select at least one meet or no results will be shown"
      :options="meets"
      initially-invalid
    />

    <FilterTagBox
      id="filter-characters"
      v-model="chosenCharacters"
      class="col-12 filter-characters-group"
      label="Select characters:"
      placeholder="Select at least one character or no results will be shown"
      :options="characters"
      initially-all
    />
  </form>

  <div class="attendances">
    <DxDataGrid
      :data-source="dataSource"
      :columns="columns"
      :filter-row="options.filterRow"
      :search-panel="options.searchPanel"
      :allow-column-reordering="true"
      :column-auto-width="true"
      :allow-column-resizing="true"
      column-resizing-mode="nextColumn"
      :row-alternation-enabled="true"
      :hover-state-enabled="true"
      :load-panel="options.loadPanel"
      :grouping="options.grouping"
      :group-panel="options.groupPanel"
      :column-chooser="options.columnChooser"
      :sync-lookup-filter-values="false"
    />
  </div>
</template>
