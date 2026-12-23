<!-- The addresses of the person and of their families, each a button opening the place popup. -->
<template>
  <ul class="list-group">
    <li v-for="line in lines" :key="line.key" :class="line.cssClass" :title="line.title">{{ line.label }}<button
        v-for="button in line.buttons"
        :key="button.key"
        type="button"
        :class="button.cssClass"
        :value="button.value"
        :title="button.title"
        :disabled="button.state === 'off' || (button.state === 'add' && !page.state.editing)"
        :data-desc="button.desc"
        :data-content-type="button.contentType"
        :data-object-id="button.objectId"
        :data-object-name="button.objectName"
        :data-address-raw="button.addressRaw"
        :data-needs-geocoding="button.needsGeocoding ? 'true' : undefined"
        @click="$emit('open', button)"
      >{{ button.text }}</button></li>
  </ul>
</template>

<script setup lang="ts">
import type { PlaceButton, PlaceLine } from '../logic/places';
import type { Page } from '../page';

defineProps<{ page: Page; lines: PlaceLine[] }>();
defineEmits<{ open: [button: PlaceButton] }>();
</script>
