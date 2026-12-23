<template>
  <div>
    <a title="Click to open a new page of the attendee info" target="_blank" :href="`/persons/attendee/${row.attendee_id}`">
      (Info)
    </a>
    {{ ' ' }}
    <u title="click to see the attendance details" class="attendee-name" role="button">{{ cell.displayValue }}</u>
    <a
      v-if="hasRegistrant"
      title="Click to open a new page of the registrant info"
      target="_blank"
      :href="`/persons/attendee/${row.registrant_attendee_id}`"
    >
      (Info)
    </a>
    <br /><br />
    <div class="btn-group-vertical btn-group-sm" role="group">
      <input
        :id="`in-${row.id}`"
        type="checkbox"
        class="btn-check roll-call-button"
        :name="String(cell.rowIndex)"
        value="checkIn"
        autocomplete="off"
        :data-check-in-category="CHECK_IN_CATEGORY"
        :data-scheduled-category="SCHEDULED_CATEGORY"
        :data-file="file"
        :checked="row.category === CHECK_IN_CATEGORY"
        @click="emit('press', 'checkIn', $event)"
      />
      <label class="btn btn-outline-success" :for="`in-${row.id}`">Check in</label>

      <input
        :id="`out-${row.id}`"
        type="checkbox"
        class="btn-check roll-call-button"
        :class="{ 'd-none': !showCheckOut }"
        :name="String(cell.rowIndex)"
        value="checkOut"
        autocomplete="off"
        :data-file="file"
        :checked="!!row.finish"
        @click="emit('press', 'checkOut', $event)"
      />
      <label class="btn btn-outline-primary" :class="{ 'd-none': !showCheckOut }" :for="`out-${row.id}`">Check out</label>
    </div>
    <i v-if="status !== undefined">({{ status }})</i>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CHECK_IN_CATEGORY, SCHEDULED_CATEGORY, type RollCallButton } from '../logic/rollCall';

const props = defineProps<{
  /** The grid's cellInfo. */
  cell: any;
  file: string;
  showCheckOut: boolean;
  categoryNames: Record<number, string>;
}>();
const emit = defineEmits<{ press: [button: RollCallButton, event: MouseEvent] }>();

const row = computed(() => props.cell.data);
const hasRegistrant = computed(() => String(row.value.attending__attendee__infos__names__original || '').includes(' by '));
/** Any other status than scheduled or checked in is spelled out beside the buttons. */
const status = computed(() =>
  [SCHEDULED_CATEGORY, CHECK_IN_CATEGORY].includes(row.value.category)
    ? undefined
    : props.categoryNames[row.value.category],
);
</script>
