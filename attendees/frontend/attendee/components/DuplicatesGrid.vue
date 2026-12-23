<!-- New person only: records that already carry one of the typed names or phone numbers. -->
<template>
  <DxDataGrid
    id="duplicates-new-attendee-datagrid-container"
    ref="grid"
    :data-source="dataSource"
    :columns="columns"
    :allow-column-reordering="true"
    :column-auto-width="true"
    :allow-column-resizing="true"
    :column-chooser="columnChooser"
    :row-alternation-enabled="true"
    :hover-state-enabled="true"
  >
    <template #nameCell="{ data }">
      <a class="text-info" :href="page.dataset.attendeeUrn + data.data.id">{{ data.data.infos.names.original }}</a>
    </template>
    <template #birthdayCell="{ data }">
      <span>{{
        data.data.actual_birthday || (data.data.estimated_birthday ? `around ${data.data.estimated_birthday}` : '')
      }}</span>
    </template>
    <template #familiesCell="{ data }">
      <span>{{ Array.isArray(data.data.folkattendee_set) ? familyNames(data.data) : '' }}</span>
    </template>
  </DxDataGrid>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import CustomStore from 'devextreme/data/custom_store';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { duplicateFilter } from '../logic/search';
import type { Page } from '../page';
import { divisionLookupStore } from '../stores/lookups';

const props = defineProps<{ page: Page; typedNames: () => Array<string | null | undefined> }>();

const page = props.page;
const grid = ref<any>(null);

const dataSource = {
  store: new CustomStore({
    key: 'id',
    load: () => {
      const filter = duplicateFilter(props.typedNames());
      return (
        filter
          ? page.api(page.dataset.attendeeSearch, { data: { include_dead: true, take: 10, filter } }).then((r) => r.data)
          : undefined
      ) as any;
    },
  }),
};

const columns = [
  {
    caption: 'Full name',
    dataField: 'infos.names',
    allowSorting: false,
    dataType: 'string',
    allowHeaderFiltering: false,
    cellTemplate: 'nameCell',
  },
  { dataField: 'gender', allowSorting: false },
  {
    dataField: 'division',
    allowSorting: false,
    lookup: { valueExpr: 'id', displayExpr: 'display_name', dataSource: { store: divisionLookupStore(page) } },
  },
  {
    caption: 'Birthday Y-M-D',
    dataField: 'birthday',
    dataType: 'string',
    allowSorting: false,
    allowHeaderFiltering: false,
    cellTemplate: 'birthdayCell',
  },
  { dataField: 'families', cellTemplate: 'familiesCell' },
];

const columnChooser = { enabled: true, mode: 'select' as const };

const familyNames = (row: any): string =>
  row.folkattendee_set
    .filter((folkAttendee: any) => folkAttendee.folk.category === 0)
    .map((folkAttendee: any) => folkAttendee.folk.display_name)
    .join(', ');

const handle = { refresh: () => grid.value?.instance?.refresh() };
page.grids.duplicates = handle;
onBeforeUnmount(() => {
  if (page.grids.duplicates === handle) delete page.grids.duplicates;
});
</script>
