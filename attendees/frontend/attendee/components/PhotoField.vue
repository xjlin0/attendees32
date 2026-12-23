<!-- The current photo, with "delete photo" (read by the server from the submitted form). -->
<template>
  <div>
    <template v-if="url">
      <a :href="url" target="_blank"><img :src="photo.preview || url" class="attendee-photo-img" /></a>
      <div class="form-check" title="If checked, it'll be deleted when you save">
        <input
          id="photo-clear"
          type="checkbox"
          name="photo-clear"
          class="form-check-input"
          :disabled="!page.state.editing"
          @click="confirmClear"
        />
        <label for="photo-clear" class="form-check-label">delete photo</label>
      </div>
    </template>
    <img v-else :src="photo.preview || page.dataset.emptyImageLink" class="attendee-photo-img" />
  </div>
</template>

<script setup lang="ts">
import type { Page } from '../page';

defineProps<{ page: Page; url?: string | null; photo: { preview: string | null } }>();

const confirmClear = (event: Event) => {
  if (!window.confirm('Are you sure?')) event.preventDefault();
};
</script>
