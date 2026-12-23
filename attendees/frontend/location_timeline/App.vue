<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { DxScheduler } from 'devextreme-vue/scheduler';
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
const { calendarsEndpoint, occurrencesEndpoint } = props.dataset;

const schedulerRef = ref<InstanceType<typeof DxScheduler> | null>(null);
let scheduler: any = null;

const occurrencesDataSource = new DataSource({
  store: occurrenceStore(occurrencesEndpoint, (loadOptions) => occurrenceParams(scheduler, loadOptions)),
});

const resources = [
  {
    fieldExpr: 'calendar',
    displayExpr: 'name',
    dataSource: new DataSource({
      store: new CustomStore({
        key: 'id',
        load: async () =>
          (await request(calendarsEndpoint, { data: { take: 9999, distinction: 'source' } })).data,
        byKey: (key: any) => request(`${calendarsEndpoint}${key}/`),
      }),
    }),
  },
];

/** The hours and cell length each view reads best with. */
const onOptionChanged = (e: any) => {
  if (!scheduler || e.name !== 'currentView') return;
  if (e.value === 'Day') scheduler.option({ startDayHour: 6, cellDuration: 60 });
  else if (e.value === 'Week') scheduler.option({ startDayHour: 8, cellDuration: 120 });
};

const views = [
  { type: 'timelineDay' as const, name: 'Day', groupOrientation: 'vertical' as const },
  { type: 'timelineWeek' as const, name: 'Week', groupOrientation: 'vertical' as const },
  { type: 'timelineMonth' as const, name: 'Month', groupOrientation: 'vertical' as const },
];
const groups = ['calendar'];
const editing = { allowUpdating: false, allowAdding: false, allowDeleting: false };
const scrolling = { mode: 'virtual' as const };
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
      <h3>Location Timeline</h3>
    </div>
    <div class="d-flex w-75">
      <div id="calendar-selector"></div>
    </div>
  </div>

  <DxScheduler
    id="timeline"
    ref="schedulerRef"
    :data-source="occurrencesDataSource"
    start-date-expr="start"
    end-date-expr="end"
    :editing="editing"
    :views="views"
    current-view="Day"
    :show-current-time-indicator="true"
    :use-drop-down-view-switcher="useDropDownViewSwitcher"
    :start-day-hour="6"
    :end-day-hour="24"
    :cell-duration="120"
    :scrolling="scrolling"
    height="80vh"
    :groups="groups"
    :resources="resources"
    @appointment-rendered="paintAppointment"
    @option-changed="onOptionChanged"
  />
</template>
