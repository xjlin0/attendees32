<!-- One attendee's participation in one activity: the join/leave checkbox and the text beside it. -->
<template>
  <input
    v-if="canToggle"
    type="checkbox"
    title="click to join/leave"
    :value="slug"
    :checked="cell.checked"
    :disabled="disabled"
    :data-attendee-id="attendeeId"
    @change="emit('toggle', $event)"
  />
  <span
    :id="cell.id !== undefined ? String(cell.id) : undefined"
    :class="cell.cssClass"
    :role="cell.role"
    :title="cell.title"
    :style="{ backgroundColor: cell.background }"
    :data-url="cell.previewUrl"
    :data-category="cell.category"
    :data-previous-category="cell.previousCategory"
    @click="cell.cssClass?.includes('directory-preview') && emit('preview', cell.previewUrl as string)"
    @dblclick="cell.id !== undefined && emit('pause')"
  >{{ cell.text }}</span>
</template>

<script setup lang="ts">
import type { MeetCell } from '../types';

defineProps<{
  cell: MeetCell;
  slug: string;
  attendeeId: string;
  canToggle: boolean;
  disabled: boolean;
}>();

const emit = defineEmits<{
  toggle: [event: Event];
  preview: [url: string];
  pause: [];
}>();
</script>
