<!-- "+ Register group" and one button per attending, each opening the attending popup. -->
<template>
  <div>
    <button
      type="button"
      class="attending-button-new attending-button btn-outline-primary btn button btn-sm"
      title="+ Add a new attending"
      :disabled="!page.state.editing"
      @click="$emit('open', null)"
    >+ Register group</button><button
      v-for="button in buttons"
      :key="button.id"
      type="button"
      class="attending-button btn button btn-sm btn-outline-success"
      :title="button.title"
      :value="button.id"
      @click="$emit('open', button.id)"
    >{{ button.label }}</button>
  </div>
</template>

<script setup lang="ts">
import type { AttendingButton } from '../logic/attendings';
import type { Page } from '../page';

defineProps<{ page: Page; buttons: AttendingButton[] }>();
defineEmits<{ open: [attendingId: string | null] }>();
</script>
