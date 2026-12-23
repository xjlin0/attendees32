<!-- The attendees list: the activity selector, the grid, and the popups it opens. -->
<template>
  <div class="d-flex justify-content-between">
    <div class="d-flex">
      <h3>Attendees and activities:</h3>
    </div>
    <DxTagBox
      ref="tagBox"
      class="meet-tag-box"
      label="Wanna add activity columns?"
      :data-source="meetSource"
      value-expr="id"
      display-expr="display_name"
      :show-clear-button="true"
      placeholder="select activities..."
      width="50%"
      :search-enabled="true"
      :grouped="true"
      :value="storedMeetIds"
      @value-changed="onMeetsChanged"
    />
    <div class="d-flex">
      <a
        v-if="dataset.allowedToCreateAttendee === 'true'"
        class="add-attendee d-flex align-items-center btn btn-outline-success btn-xs"
        title="add a new attendee"
        role="button"
        :href="dataset.createAttendeeUrn"
      >+Add Attendee</a>
    </div>
  </div>

  <AttendeesGrid
    ref="grid"
    :attendees-endpoint="dataset.attendeesEndpoint!"
    :divisions-endpoint="dataset.divisionsEndpoint!"
    :default-attendingmeets-endpoint="dataset.attendingmeetsDefaultEndpoint!"
    :attendingmeets-url="dataset.attendingmeetsUrl!"
    :attendee-urn="dataset.attendeeUrn!"
    :family-attendances-urn="dataset.familyAttendancesUrn!"
    :see-all-attendees="Boolean(dataset.seeAllAttendees)"
    :categories="categories"
    :meets="meets"
    :shown-meets="shownMeets"
    :meet-ids="meetIds"
    @preview="openPreview"
    @neighbors="openNeighbors"
    @reset="resetMeets"
  />

  <DirectoryPreview ref="preview" @busy="grid?.setBusy($event)" />
  <NearestNeighbors ref="neighbors" :available-meets="(meets as any)" />
</template>

<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import { DxTagBox } from 'devextreme-vue/tag-box';
import DataSource from 'devextreme/data/data_source';
import NearestNeighbors from '../shared/NearestNeighbors.vue';
import { accessItemFromSessionStorage, datagridStorageKeys } from '../shared/utilities';
import AttendeesGrid from './components/AttendeesGrid.vue';
import DirectoryPreview from './components/DirectoryPreview.vue';
import { meetsByIds } from './columns';
import type { FolkCity, Meet } from './types';

const props = defineProps<{ dataset: Record<string, string | undefined> }>();

const meets: Meet[] = JSON.parse(document.getElementById('organization-available-meets')!.textContent!);
const categories = {
  scheduled: parseInt(props.dataset.scheduledCategory!, 10),
  paused: parseInt(props.dataset.pausedCategory!, 10),
};
const meetSource = new DataSource({ store: meets, key: 'id', group: 'assembly_name' } as any);

const storedMeetIds: number[] =
  accessItemFromSessionStorage(datagridStorageKeys.attendeeListViewOpts, 'selectedMeetIds') || [];
const meetIds = shallowRef<number[]>(storedMeetIds);
// On load the columns follow the list of activities; afterwards, the order they were picked in.
const shownMeets = shallowRef<Meet[]>(meets.filter((meet) => storedMeetIds.includes(meet.id)));

const tagBox = ref<any>(null);
const grid = ref<InstanceType<typeof AttendeesGrid> | null>(null);
const preview = ref<InstanceType<typeof DirectoryPreview> | null>(null);
const neighbors = ref<InstanceType<typeof NearestNeighbors> | null>(null);

function onMeetsChanged(e: { value?: number[] | null }) {
  const ids = e.value || [];
  accessItemFromSessionStorage(datagridStorageKeys.attendeeListViewOpts, 'selectedMeetIds', ids);
  meetIds.value = ids;
  shownMeets.value = meetsByIds(meets, ids);
}

const resetMeets = () => tagBox.value?.instance.option('value', []);

const openPreview = (url: string, fullName: string) => preview.value?.open(url, fullName);

const openNeighbors = (place: FolkCity, attendeeId: string) =>
  neighbors.value?.open(place.places__id, String(place.address__raw), attendeeId);
</script>
