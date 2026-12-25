<script setup lang="ts">
/** A labelled multiple choice with an "all" box: what select2 and its checkbox did. */
import { ref } from 'vue';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { allChosen, inOptionOrder, type FilterOption } from './filters';

const props = defineProps<{
  id: string;
  label: string;
  placeholder: string;
  options: FilterOption[];
  modelValue: string[];
  /** Ticked from the start; afterwards it follows the choices. */
  initiallyAll?: boolean;
  /** Outlined red from the start; afterwards whenever nothing is chosen. */
  initiallyInvalid?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();

const all = ref(Boolean(props.initiallyAll));
const invalid = ref(Boolean(props.initiallyInvalid));
const inputAttr = { name: 'meets', 'aria-label': props.label };
// The options are a local array: DevExtreme's limit on a server filter string only logs warnings here.
const NO_FILTER_LIMIT = Number.MAX_SAFE_INTEGER;

const choose = (values: string[]) => {
  const chosen = inOptionOrder(values, props.options);
  all.value = allChosen(chosen, props.options);
  invalid.value = !chosen.length;
  emit('update:modelValue', chosen);
};

// Also fires when the new `modelValue` comes back down, which is not another choice.
const onValueChanged = (e: { value?: string[] }) => {
  const values = inOptionOrder(e.value || [], props.options);
  if (String(values) !== String(props.modelValue)) choose(values);
};

const onToggleAll = (event: Event) => {
  const box = event.target as HTMLInputElement;
  choose(box.checked ? props.options.map((o) => o.slug) : []);
  // With nothing to choose `all` does not change, so Vue would leave the box ticked.
  box.checked = all.value;
};
</script>

<template>
  <div class="form-group d-flex flex-column">
    <label class="control-label" :for="id">{{ label }}</label>
    <div class="input-group flex-nowrap for-select-all">
      <!-- The changing classes stay off the widget: Vue would overwrite DevExtreme's own. -->
      <div class="filter-tag-box search-filters" :class="[id, { 'is-invalid': invalid }]">
        <DxTagBox
          :id="id"
          :items="options"
          :value="modelValue"
          value-expr="slug"
          display-expr="display_name"
          :placeholder="placeholder"
          :search-enabled="true"
          :show-clear-button="true"
          :max-filter-query-length="NO_FILTER_LIMIT"
          :is-valid="!invalid"
          :input-attr="inputAttr"
          item-template="option"
          tag-template="choice"
          @value-changed="onValueChanged"
        >
          <template #option="{ data }">
            <div :title="data.slug">{{ data.display_name }}</div>
          </template>
          <template #choice="{ data }">
            <div class="dx-tag-content" :title="data.slug">
              <span>{{ data.display_name }}</span>
              <div class="dx-tag-remove-button"></div>
            </div>
          </template>
        </DxTagBox>
      </div>
      <div class="input-group-append d-flex" title="select all items">
        <div class="input-group-text py-0">
          <input type="checkbox" autocomplete="off" class="select-all me-1" :checked="all" @change="onToggleAll">
          all
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.filter-tag-box {
  flex: 1 1 auto;
  min-width: 0;
}
/* A long name moves its chip to the next line; it is not wrapped inside the chip. */
.filter-tag-box :deep(.dx-tag) {
  white-space: nowrap;
}
</style>
