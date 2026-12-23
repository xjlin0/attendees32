<script setup lang="ts">
import AttendingsPage from '../shared/assembly/AttendingsPage.vue';
import { allAttendingsColumns } from '../shared/assembly/columns';
import { readOptions } from '../shared/assembly/filters';

const props = defineProps<{ dataset: DOMStringMap }>();

const meets = readOptions('organization-available-meets');
const characters = readOptions('organization-available-characters');
const columns = allAttendingsColumns(meets);
</script>

<template>
  <h3>
    Attending of people by groups (prefiltered by assembly, but filename/url suggest all assemblies) [This table looks good for browsing but hard for editing UI]
  </h3>
  <AttendingsPage
    :endpoint="props.dataset.attendingsEndpoint!"
    :meets="meets"
    :characters="characters"
    :columns="columns"
  />
</template>
