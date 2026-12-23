<template>
  <div class="roster-footer-newcomer-pill" title="Last added record, click to view details" @click="emit('open')">
    <span class="roster-footer-newcomer-name">{{ name || 'New Attendee' }}</span>
    <span class="badge bg-success text-white ms-1 px-1 py-0" style="font-size: 0.7em;" title="Checked in">
      <i class="fas fa-check"></i>
    </span>
    <button
      type="button"
      class="roster-footer-newcomer-close ms-2"
      aria-label="Dismiss"
      title="Dismiss"
      @click.stop="emit('dismiss')"
    >&times;</button>
  </div>
</template>

<script setup lang="ts">
/** The last attendee added from this page, shown in the grid footer. */
defineProps<{ name?: string }>();
const emit = defineEmits<{ (e: 'open'): void; (e: 'dismiss'): void }>();
</script>
