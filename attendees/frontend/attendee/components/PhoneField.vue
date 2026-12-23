<!-- A phone number, shown grouped and stored bare. -->
<template>
  <div>
    <DxTextBox
      :id="id"
      :read-only="!page.state.editing"
      :value="initial"
      placeholder="+1(510)000-0000"
      @value-changed="onValueChanged"
    >
      <!-- the form does not attach an item's rules to an editor drawn by a slot: the slot's widget is
           created after the form has already looked for it -->
      <DxValidator :validation-group="form" :validation-rules="rules" />
    </DxTextBox>
  </div>
</template>

<script setup lang="ts">
import { DxTextBox } from 'devextreme-vue/text-box';
import { DxValidator } from 'devextreme-vue/validator';
import { formatPhone, PHONE_MESSAGE, PHONE_PATTERN, unformatPhone } from '../logic/phone';
import type { Page } from '../page';

const props = defineProps<{
  page: Page;
  id: string;
  dataField: string;
  stored?: string | null;
  form: { updateData: (field: string, value: unknown) => void };
  /** What is typed in each phone box, for the duplicate search. */
  typed: Record<string, string>;
}>();

const rules = [{ type: 'pattern' as const, pattern: PHONE_PATTERN, message: PHONE_MESSAGE }];
const initial = formatPhone(props.stored);
props.typed[props.id] = initial;

const onValueChanged = (e: { value?: string | null }) => {
  const value = e.value || '';
  props.typed[props.id] = value;
  props.form.updateData(props.dataField, unformatPhone(value));
};
</script>
