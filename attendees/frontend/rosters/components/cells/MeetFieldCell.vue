<template>
  <div class="roster-meet-field" :data-revision="revision">
    <span v-if="!enrollments.length" class="text-muted fst-italic">(None)</span>
    <div v-else class="roster-cell-lines">
      <div v-for="(am, index) in enrollments" :key="index" class="roster-inline-line">
        <span v-if="multiMeet && am.meet_name" class="roster-meet-label">{{ am.meet_name }}:</span>
        <InlineSelect
          :text="nameOf(am) || '(None)'"
          :empty="!nameOf(am)"
          :editable="editable"
          :value="currentId(am)"
          display-expr="display_name"
          :min-width="150"
          :load-choices="() => loadChoices(field, am.meet_id)"
          :save="(value, choices) => save(am, value, choices)"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/** Team or character, one line per enrollment of the row. */
import { computed } from 'vue';
import InlineSelect from './InlineSelect.vue';
import type { AttendingMeetField, Choice } from '../../composables/useInlineEdits';

const props = defineProps<{
  row: any;
  /** bumped whenever the (plain) row object changed, to render again */
  revision: number;
  field: AttendingMeetField;
  multiMeet: boolean;
  editable: boolean;
  loadChoices: (field: AttendingMeetField, meetId: any) => Promise<Choice[]>;
  saveField: (row: any, am: any, field: AttendingMeetField, value: any, choices: Choice[]) => Promise<unknown>;
}>();

const enrollments = computed<any[]>(() => (props.revision, props.row.attendingmeets?.length ? [...props.row.attendingmeets] : []));

const nameOf = (am: any): string => (props.field === 'team' ? am.team_name : am.character_name);
const currentId = (am: any) => (props.field === 'team' ? am.team_id : am.character_id) || null;
const save = (am: any, value: any, choices: Choice[]) => props.saveField(props.row, am, props.field, value, choices);
</script>
