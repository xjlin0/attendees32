<!-- "New family for attendee+" and one button per family, each opening the family popup. -->
<template>
  <div>
    <button
      type="button"
      class="family-button-new family-button btn-outline-primary btn button btn-sm "
      title="+ Create a new family for the attendee"
      :disabled="!page.state.editing"
      @click="$emit('open', null)"
    >New family for attendee+</button><button
      v-for="family in families"
      :key="family.key"
      type="button"
      class="btn-outline-success family-button btn button btn-sm "
      :value="family.id"
      @click="$emit('open', family)"
    >{{ family.name }}</button>
  </div>
</template>

<script setup lang="ts">
import type { Page } from '../page';

export interface FamilyButton {
  key: number;
  id: string;
  name: string;
}

defineProps<{ page: Page; families: FamilyButton[] }>();
defineEmits<{ open: [family: FamilyButton | null] }>();
</script>
