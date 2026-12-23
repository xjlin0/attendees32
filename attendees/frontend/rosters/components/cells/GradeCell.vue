<template>
  <div class="roster-inline-cell-line" :data-revision="revision">
    <InlineSelect
      v-if="row.attendee_id"
      :text="label"
      :empty="empty"
      :editable="editable"
      :value="grade"
      display-expr="label"
      :min-width="140"
      :load-choices="gradeChoices"
      :save="(value) => saveGrade(row, value)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import InlineSelect from './InlineSelect.vue';
import type { Choice } from '../../composables/useInlineEdits';

const props = defineProps<{
  row: any;
  revision: number;
  editable: boolean;
  gradeChoices: () => Choice[];
  saveGrade: (row: any, value: any) => Promise<unknown>;
}>();

const grade = computed<number | null>(() => {
  void props.revision;
  const raw = props.row.grade;
  return raw !== undefined && raw !== null && raw !== '' ? Number(raw) : null;
});
const choice = computed(() => props.gradeChoices().find((g) => g.id === grade.value));
const label = computed(() => choice.value?.label ?? (grade.value !== null ? String(grade.value) : '(None)'));
const empty = computed(() => !choice.value || choice.value.id === null);
</script>
