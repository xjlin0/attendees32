<!--
  The "Nearest Neighbors" popup: the people living closest to a place, with an activity filter.
  (Replaces static/js/whereabouts/nearest_neighbors.js.)

  Usage
    import NearestNeighbors from '../shared/NearestNeighbors.vue';
    <NearestNeighbors ref="neighbors" :available-meets="meets" />
    const neighbors = ref<InstanceType<typeof NearestNeighbors>>();
    neighbors.value?.open(placeId, addressName, targetAttendeeId);

  Props
    availableMeets?: Array<{ slug: string; display_name: string; assembly_name: string }>
      Activities offered by the filter box, grouped by assembly_name. No box when empty or absent.

  Exposed
    open(placeId, addressName, targetAttendeeId): void
      Shows the neighbors of `placeId`; the title is "Nearest Neighbors for <addressName>".
      Does nothing without a placeId. The filter starts empty on every open.
      targetAttendeeId goes out as the X-Target-Attendee-Id header, which the endpoint requires:
        attendee update page: the page's attendee id
        attendees list page:  the id of the clicked row (rowData.key)
    close(): void

  Events
    hidden   the popup has closed.

  Permission gating (who gets a link that calls open) is the page's job.
  DOM kept for tests and CSS: #nearest-neighbors-grid, #nearest-neighbors-meets,
  .nearest-neighbors-popup-wrapper[data-testid=nearest-neighbors-popup].
-->
<template>
  <div class="popup-nearest-neighbors">
    <DxPopup
      v-if="current"
      :key="current.session"
      :visible="current.visible"
      :title="current.title"
      :width="current.width"
      height="80vh"
      :drag-enabled="true"
      :show-close-button="true"
      :wrapper-attr="wrapperAttr"
      @update:visible="setVisible"
      @hidden="onHidden"
    >
      <div class="nearest-neighbors-content">
        <DxTagBox
          v-if="current.meets"
          id="nearest-neighbors-meets"
          style="margin-bottom: 10px; flex: 0 0 auto"
          label="Show attendees joining at least one of activities"
          :data-source="current.meets"
          value-expr="slug"
          display-expr="display_name"
          placeholder="Select none for all activities."
          :show-clear-button="true"
          :search-enabled="true"
          :grouped="true"
          @value-changed="onMeetsChanged"
        />
        <DxDataGrid
          id="nearest-neighbors-grid"
          ref="grid"
          style="flex: 1 1 auto; min-height: 0; width: 100%"
          :data-source="current.store"
          height="100%"
          :remote-operations="remoteOperations"
          :scrolling="scrolling"
          :paging="paging"
          :show-borders="true"
          :column-auto-width="true"
          :allow-column-resizing="true"
          column-resizing-mode="nextColumn"
          :word-wrap-enabled="false"
          :row-alternation-enabled="true"
        >
          <DxColumn data-field="distance" caption="Direct distance" data-type="string" />
          <DxColumn data-field="place.attendee_name" caption="Attendee" cell-template="attendeeCell" />
          <DxColumn data-field="place.address.display_name" caption="Address link to map" cell-template="addressCell" />
          <template #attendeeCell="{ data }">
            <a
              v-if="data.data.place.attendee_id"
              target="_blank"
              :href="`/persons/attendee/${data.data.place.attendee_id}`"
            >{{ data.value }}</a>
            <span v-else>{{ data.value }}</span>
          </template>
          <template #addressCell="{ data }">
            <a v-if="data.data.place.address?.raw" target="_blank" :href="mapUrl(data.data.place.address.raw)">{{ data.value }}</a>
            <span v-else>{{ data.value }}</span>
          </template>
        </DxDataGrid>
      </div>
    </DxPopup>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, toRaw } from 'vue';
import { DxPopup } from 'devextreme-vue/popup';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { DxDataGrid, DxColumn } from 'devextreme-vue/data-grid';
import DataSource from 'devextreme/data/data_source';
import { createNeighborsStore, mapUrl } from './nearestNeighborsStore';

export interface NeighborMeet {
  slug: string;
  display_name: string;
  assembly_name: string;
  [key: string]: unknown;
}

const props = defineProps<{ availableMeets?: NeighborMeet[] | null }>();
const emit = defineEmits<{ hidden: [] }>();

// Constants, so that a re-render does not hand the widgets "new" options. (The popup is centred on the
// window by default.)
const wrapperAttr = { 'data-testid': 'nearest-neighbors-popup', class: 'nearest-neighbors-popup-wrapper' };
const remoteOperations = { paging: true };
const scrolling = { mode: 'infinite', showScrollbar: 'always' } as const;
const paging = { pageSize: 20 };

interface Session {
  session: number;
  visible: boolean;
  title: string;
  width: string;
  store: ReturnType<typeof createNeighborsStore>;
  meets: DataSource | null;
}

// Shallow: the store and data source must not be wrapped in reactive proxies.
const current = shallowRef<Session | null>(null);
const grid = ref<InstanceType<typeof DxDataGrid> | null>(null);
let selectedMeets: string[] = [];
let sessions = 0;

const patch = (changes: Partial<Session>) => {
  if (current.value) current.value = { ...current.value, ...changes };
};

function open(placeId: string | null | undefined, addressName: string, targetAttendeeId: string) {
  if (!placeId) return;
  selectedMeets = [];
  const meets = props.availableMeets;
  current.value = {
    session: ++sessions,
    visible: true,
    title: `Nearest Neighbors for ${addressName}`,
    width: window.innerWidth < 768 ? '100vw' : '60vw',
    store: createNeighborsStore(placeId, targetAttendeeId, () => selectedMeets),
    meets: meets && meets.length > 0
      ? new DataSource({ store: toRaw(meets).map((meet) => toRaw(meet)), key: 'slug', group: 'assembly_name' } as any)
      : null,
  };
}

const close = () => patch({ visible: false });
const setVisible = (visible: boolean) => {
  if (current.value && current.value.visible !== visible) patch({ visible });
};

function onHidden() {
  current.value = null;
  emit('hidden');
}

function onMeetsChanged(e: { value?: string[] | null }) {
  selectedMeets = e.value || [];
  (grid.value as any)?.instance?.refresh();
}

defineExpose({ open, close });
</script>

<style scoped>
.nearest-neighbors-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}
</style>
