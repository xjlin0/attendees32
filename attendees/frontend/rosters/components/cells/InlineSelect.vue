<template>
  <span
    :key="text"
    v-show="!editing"
    :class="{ 'empty-val': empty, 'roster-editable-val': editable }"
    @click="start"
  >{{ text }}</span>
  <div v-if="editing" class="roster-inline-editor-container">
    <DxSelectBox
      v-if="choices"
      ref="selectBox"
      :data-source="choices"
      value-expr="id"
      :display-expr="displayExpr"
      :value="initialValue"
      :search-enabled="true"
      width="100%"
      :drop-down-options="dropDownOptions"
      @value-changed="onValueChanged"
      @closed="onClosed"
    />
  </div>
</template>

<script setup lang="ts">
/** A value that turns into a select box when clicked and saves what is picked. */
import { nextTick, ref, shallowRef } from 'vue';
import { DxSelectBox } from 'devextreme-vue/select-box';

const props = defineProps<{
  text: string;
  empty: boolean;
  editable: boolean;
  value: number | string | null;
  displayExpr: string;
  minWidth: number;
  loadChoices: () => any[] | Promise<any[]>;
  save: (value: any, choices: any[]) => Promise<unknown>;
}>();

const editing = ref(false);
const choices = shallowRef<any[] | null>(null);
const initialValue = ref<number | string | null>(null);
const selectBox = ref<any>(null);
const dropDownOptions = { minWidth: props.minWidth };
let changed = false;

const stop = () => {
  editing.value = false;
  choices.value = null;
};

const start = async (event: Event) => {
  if (!props.editable) return;
  // the click is for this value only, not for selecting the row
  event.stopPropagation();
  if (editing.value) return;
  editing.value = true;
  changed = false;
  initialValue.value = props.value;
  choices.value = await props.loadChoices();
  await nextTick();
  setTimeout(() => selectBox.value?.instance?.open(), 50);
};

const onValueChanged = async (event: { value: any }) => {
  if (event.value === initialValue.value) {
    stop();
    return;
  }
  changed = true;
  try {
    await props.save(event.value, choices.value || []);
  } finally {
    stop();
  }
};

/** Closing the list without picking anything puts the value back. */
const onClosed = () => {
  setTimeout(() => {
    if (!changed && editing.value) stop();
  }, 100);
};
</script>
