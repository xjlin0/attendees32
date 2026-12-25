<script setup lang="ts">
/** "Attendings by assembly": the chosen meets and characters fill the grid and reveal a column per meet. */
import { computed, ref, watch } from 'vue';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import CustomStore from 'devextreme/data/custom_store';
import { debounce } from '../utilities';
import FilterTagBox from './FilterTagBox.vue';
import { attendingsUrl, charactersFromUrl, columnToggles, fetchForGrid, type FilterOption } from './filters';

const props = defineProps<{
  endpoint: string;
  meets: FilterOption[];
  characters: FilterOption[];
  columns: any[];
  loadingText?: string;
}>();

const chosenMeets = ref<string[]>([]);
const chosenCharacters = ref<string[]>(charactersFromUrl(window.location.search, props.characters));
const url = ref<string | null>(null);
const grid = ref<InstanceType<typeof DxDataGrid>>();

// The server pages these (20 rows) and the grid filters, sorts and groups what it got.
const dataSource = computed(() => {
  const current = url.value;
  return current ? new CustomStore({ load: () => fetchForGrid(current) }) : null;
});

let shownMeets: string[] = [];
const fetchAttendings = debounce(250, () => {
  const meets = [...chosenMeets.value];
  const { hide, show } = columnToggles(shownMeets, meets);
  url.value = attendingsUrl(props.endpoint, meets, chosenCharacters.value);
  const instance = grid.value?.instance;
  instance?.beginUpdate();
  hide.forEach((meet) => instance?.columnOption(meet, 'visible', false));
  show.forEach((meet) => instance?.columnOption(meet, 'visible', true));
  instance?.endUpdate();
  shownMeets = meets;
});
watch([chosenMeets, chosenCharacters], fetchAttendings);

// Kept out of the template: a new object on a re-render would reset what the user set on the grid.
const options = {
  filterRow: { visible: true },
  searchPanel: { visible: true },
  grouping: { autoExpandAll: true },
  groupPanel: { visible: 'auto' as const },
  columnChooser: { enabled: true, mode: 'select' as const },
  columnFixing: { enabled: true },
  loadPanel: props.loadingText ? { enabled: true, message: props.loadingText } : { enabled: true },
};
const columns = props.columns;

const onCellPrepared = (e: any) => {
  if (e.rowType === 'header' && e.column.dataHtmlTitle) e.cellElement.setAttribute('title', e.column.dataHtmlTitle);
};
</script>

<template>
  <form class="d-flex flex-wrap attendings-filter" @submit.prevent>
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
      class="col-6 filter-characters-group"
      label="Select characters:"
      placeholder="Select at least one character or no results will be shown"
      :options="characters"
    />
  </form>

  <div class="attendings">
    <DxDataGrid
      ref="grid"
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
      :word-wrap-enabled="false"
      :grouping="options.grouping"
      :group-panel="options.groupPanel"
      :column-chooser="options.columnChooser"
      :column-fixing="options.columnFixing"
      :sync-lookup-filter-values="false"
      @cell-prepared="onCellPrepared"
    />
  </div>
</template>
