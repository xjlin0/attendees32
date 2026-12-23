<template>
  <div class="text-center roster-cell-wrapper" :data-revision="revision" @click="onBackground">
    <span v-if="state.notAttending" class="not-attending-text">Not Attending</span>
    <template v-else>
      <button :key="`in-${state.checkedIn}`" :class="checkInClass" @click="emit('toggle')">{{ state.checkedIn ? 'Checked In' : 'Check In' }}</button>
      <button
        :key="`out-${state.checkedOut}`"
        v-show="state.checkedIn"
        class="roster-btn roster-btn-out"
        :class="{ 'checked-out': state.checkedOut }"
        @click="emit('check-out')"
      >{{ state.checkedOut ? 'Checked Out' : 'Out' }}</button>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * The check-in and check-out buttons of one attendee at one gathering. The buttons are keyed by their
 * state: DevExtreme's search highlighting splits text nodes, so a changed text needs a new element.
 */
import { computed } from 'vue';
import { Gathering } from '../../types';
import { cellState } from '../../composables/attendance';

const props = defineProps<{ row: any; revision: number; gathering: Gathering | null }>();
const emit = defineEmits<{ (e: 'toggle'): void; (e: 'check-out'): void; (e: 'highlight'): void }>();

// the row is a plain object: `revision` is what says it changed
const state = computed(() => (void props.revision, cellState(props.row, props.gathering)));

const checkInClass = computed(() => {
  if (state.value.checkedIn) return 'roster-btn checked-in';
  return state.value.status === 'expired' ? 'roster-btn roster-btn-normal' : 'roster-btn';
});

const onBackground = (event: Event) => {
  if (!state.value.notAttending && !(event.target as HTMLElement).closest('button')) emit('highlight');
};
</script>
