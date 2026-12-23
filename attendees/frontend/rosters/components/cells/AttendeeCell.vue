<template>
  <div class="attendee-info" :data-revision="revision">
    <template v-if="showPhotos">
      <img v-if="row.photo_url" :src="row.photo_url" class="attendee-photo" alt="Photo">
      <div v-else class="attendee-photo d-flex justify-content-center align-items-center bg-light text-muted">
        <i class="fas fa-user"></i>
      </div>
    </template>
    <div class="attendee-links-container" style="min-width: 0;">
      <div class="attendee-primary-line text-truncate">
        <span v-if="warning" class="text-danger fw-bold me-1" :title="warning" style="font-size: 1.1em; cursor: help;">⚠</span><u><a
          :href="`/persons/attendee/${row.attendee_id}`"
          target="_blank"
          class="attendee-info-link"
          title="Click to open a new page of attendee info"
        >(Info)</a></u>{{ ' ' }}<u
          class="attendee-name-link"
          role="button"
          title="Click to edit enrollment details"
          @click.prevent="emit('open', row)"
        >{{ row.attendee_name }}</u>
      </div>
      <div v-if="siblings.length" class="attendee-siblings">
        <div
          v-for="(sibling, index) in siblings"
          :key="index"
          class="attendee-sibling-item text-truncate"
          :title="`${sibling.name} (${sibling.attending ? 'Attending' : 'Not attending'})`"
        >
          <span class="text-secondary me-1" style="font-size: 0.85em;">👥</span><u
            class="sibling-search-link"
            :class="sibling.attending ? 'text-success fw-semibold' : 'text-muted'"
            role="button"
            title="Click to search this sibling in the roster"
            @click.prevent.stop="sibling.name && emit('search', sibling.name)"
          >{{ sibling.name }}</u>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ row: any; revision: number; showPhotos: boolean; showSiblings: boolean }>();
const emit = defineEmits<{ (e: 'open', row: any): void; (e: 'search', name: string): void }>();

const warning = computed<string>(() => {
  void props.revision;
  return (props.row.attendingmeets || []).find((am: any) => am?.infos?.special?.check_in)?.infos.special.check_in || '';
});

const siblings = computed<any[]>(() =>
  (props.showSiblings && Array.isArray(props.row.siblings) ? props.row.siblings : []));
</script>
