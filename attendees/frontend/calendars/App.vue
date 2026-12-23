<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { DxScheduler } from 'devextreme-vue/scheduler';
import { DxSelectBox } from 'devextreme-vue/select-box';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { request } from '../shared/http';
import {
  isNarrow,
  occurrenceParams,
  occurrenceStore,
  paintAppointment,
  watchViewSwitcher,
} from '../shared/occurrences';

const props = defineProps<{ dataset: Record<string, string> }>();
const { calendarsEndpoint, occurrencesEndpoint, organizationDefaultCalendar } = props.dataset;

const calendar = shallowRef<number | null>(parseInt(organizationDefaultCalendar, 10));
const schedulerRef = ref<InstanceType<typeof DxScheduler> | null>(null);
// Set once the widget exists. Its first load, made while it is being created, has no dates.
let scheduler: any = null;

const calendarsDataSource = new DataSource({
  store: new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => {
      const params: Record<string, any> = { take: 9999, distinction: 'source' };
      if (loadOptions.searchValue) {
        params.searchValue = loadOptions.searchValue;
        params.searchOperation = loadOptions.searchOperation;
        params.searchExpr = loadOptions.searchExpr;
      }
      return (await request(calendarsEndpoint, { data: params })).data;
    },
    byKey: (key: any) => request(`${calendarsEndpoint}${key}/`),
  }),
});

const occurrencesDataSource = new DataSource({
  store: occurrenceStore(occurrencesEndpoint, (loadOptions) =>
    occurrenceParams(scheduler, loadOptions, { calendar: calendar.value }),
  ),
});

const onCalendarChanged = (e: any) => {
  calendar.value = e.value;
  if (e.value && scheduler) scheduler.getDataSource().reload();
};

const views = ['agenda' as const, 'day' as const, 'week' as const, 'month' as const];
const editing = { allowUpdating: false, allowAdding: false, allowDeleting: false };
const useDropDownViewSwitcher = isNarrow();

let stopWatching = () => {};
onMounted(() => {
  scheduler = (schedulerRef.value as any).instance;
  stopWatching = watchViewSwitcher(() => scheduler);
});
onUnmounted(() => stopWatching());
</script>

<template>
  <div class="d-flex justify-content-between">
    <div class="d-flex">
      <h3>Calendar</h3>
    </div>
    <div class="d-flex w-75">
      <DxSelectBox
        id="calendar-selector"
        :value="calendar"
        :data-source="calendarsDataSource"
        value-expr="id"
        display-expr="name"
        :search-enabled="true"
        width="100%"
        @value-changed="onCalendarChanged"
      />
    </div>
  </div>

  <DxScheduler
    id="scheduler"
    ref="schedulerRef"
    :data-source="occurrencesDataSource"
    start-date-expr="start"
    end-date-expr="end"
    :editing="editing"
    :views="views"
    current-view="day"
    :show-current-time-indicator="true"
    :use-drop-down-view-switcher="useDropDownViewSwitcher"
    :start-day-hour="8"
    :end-day-hour="23"
    height="80vh"
    @appointment-rendered="paintAppointment"
  />
</template>
