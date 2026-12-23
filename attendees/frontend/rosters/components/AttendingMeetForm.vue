<template>
  <DxForm
    :form-data="formData"
    width="100%"
    :col-count="colCount"
    :col-count-by-screen="COL_COUNT_BY_SCREEN"
    :items="items"
    @initialized="(e) => emit('ready', e.component)"
  >
    <template #header>
      <AttendingMeetHeader :attendee="attendee" @search="(name) => emit('search', name)" />
    </template>
  </DxForm>
</template>

<script setup lang="ts">
/** The form of one enrollment. Its options are fixed; the dialog makes a new one per enrollment. */
import { DxForm } from 'devextreme-vue/form';
// the items name their editors, so each editor's widget has to be registered
import 'devextreme/ui/date_box';
import 'devextreme/ui/select_box';
import 'devextreme/ui/text_area';
import AttendingMeetHeader from './AttendingMeetHeader.vue';

defineProps<{ formData: any; items: any[]; colCount: number; attendee: any }>();
const emit = defineEmits<{ (e: 'ready', form: any): void; (e: 'search', name: string): void }>();

const COL_COUNT_BY_SCREEN = { xs: 1, sm: 1, md: 2, lg: 2 };
</script>
