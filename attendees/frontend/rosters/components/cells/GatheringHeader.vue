<template>
  <div class="text-center roster-header-cell" style="cursor: pointer;" @click="emit('highlight')">
    <div v-if="multiMeet && meetName" class="roster-header-meet">{{ meetName }}</div>
    <div class="roster-header-time" :class="{ single: !(multiMeet && meetName) }">{{ time }}</div>
    <div class="roster-header-count" :data-col-id="colId">({{ count }})</div>
  </div>
</template>

<script setup lang="ts">
/** Meet (when several are shown), time and "checked in[/enrolled]" of a gathering column. */
import { computed } from 'vue';
import { Gathering } from '../../types';
import { formatColumnTime, gatheringMeetName } from '../../composables/gridColumns';
import { formatAttendanceDisplay, meetsInfoMap } from '../../composables/useLookups';

const props = defineProps<{ gathering: Gathering | null; colId: string; multiMeet: boolean }>();
const emit = defineEmits<{ (e: 'highlight'): void }>();

const meetName = computed(() => gatheringMeetName(props.gathering, meetsInfoMap));
const time = computed(() => formatColumnTime(props.gathering?.start));
const count = computed(() =>
  formatAttendanceDisplay(props.gathering?.attendances_count ?? 0, props.gathering?.enrolled_count ?? null));
</script>
