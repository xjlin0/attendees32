<template>
  <Teleport to="head">
    <component :is="'style'" id="roster-column-highlight-style">{{ css }}</component>
  </Teleport>
</template>

<script setup lang="ts">
/** Shades the gathering column the user last worked in; a click elsewhere clears it. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { Gathering } from '../types';
import { columnHighlightCss } from '../composables/gridColumns';

const index = ref<number | null>(null);
const css = computed(() => columnHighlightCss(index.value));
const gathering = shallowRef<Gathering | null>(null);

const highlight = (columnIndex: number | null | undefined, meta: Gathering | null) => {
  if (columnIndex === undefined || columnIndex === null) return;
  gathering.value = meta || null;
  index.value = columnIndex;
};

const clear = () => {
  index.value = null;
  gathering.value = null;
};

/** The highlighted gathering, preselected when adding an attendee. */
const current = () => (index.value !== null ? gathering.value : null);

const onDocumentClick = (event: Event) => {
  if (index.value === null) return;
  const grid = document.getElementById('rosters-datagrid-container');
  const target = event.target as HTMLElement;
  if (grid && !grid.contains(target) && !target.closest('.dx-overlay-content') && !target.closest('.add-attendee')) {
    clear();
  }
};

onMounted(() => document.addEventListener('click', onDocumentClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));

defineExpose({ highlight, clear, current });
</script>
