<template>
  <Teleport v-for="(target, index) in targets" :key="`${renders}-${index}`" :to="target">
    <NewcomerPill
      v-if="newcomer"
      :name="newcomer.name"
      @open="popup?.open(newcomer)"
      @dismiss="emit('dismiss')"
    />
  </Teleport>
  <NewcomerPopup ref="popup" @locate="(info) => emit('locate', info)" />
</template>

<script setup lang="ts">
/**
 * Puts the last added attendee into the grid's footer cell(s), which DevExtreme owns and replaces;
 * the grid calls `render` whenever it rendered. Separate from the grid component so that changing it
 * does not re-render the grid.
 */
import { ref, shallowRef } from 'vue';
import NewcomerPill from './NewcomerPill.vue';
import NewcomerPopup from './NewcomerPopup.vue';

const emit = defineEmits<{ (e: 'dismiss'): void; (e: 'locate', newcomer: any): void }>();

const newcomer = shallowRef<any>(null);
const targets = shallowRef<Element[]>([]);
const renders = ref(0);
const popup = ref<InstanceType<typeof NewcomerPopup> | null>(null);

const render = (gridElement: Element | undefined, info: any) => {
  newcomer.value = info;
  const cells = info && gridElement ? Array.from(gridElement.querySelectorAll('.roster-footer-newcomer-cell')) : [];
  targets.value = cells.map((cell) => cell.querySelector('.dx-datagrid-summary-item') || cell);
  renders.value += 1;
};

defineExpose({ render });
</script>
