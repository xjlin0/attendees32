<template>
  <div class="attendingmeets-modal-header d-flex align-items-start p-2 bg-light rounded border">
    <a v-if="attendee.photo_url" :href="attendee.photo_url" target="_blank" title="Click to view full image" class="me-3 d-inline-block flex-shrink-0">
      <img :src="attendee.photo_url" class="attendingmeets-modal-photo" :alt="attendee.attendee_name || 'Attendee'">
    </a>
    <div v-else class="attendingmeets-modal-photo d-flex justify-content-center align-items-center bg-white text-muted me-3 flex-shrink-0">
      <i class="fas fa-user fa-3x text-secondary"></i>
    </div>

    <div class="attendingmeets-modal-info flex-grow-1" style="min-width: 0;">
      <div class="d-flex align-items-center flex-wrap">
        <span class="fs-5 fw-bold text-dark me-2">{{ attendee.attendee_name || '' }}</span>
        <u v-if="attendee.attendee_id"><a :href="`/persons/attendee/${attendee.attendee_id}`" target="_blank" class="attendee-info-link" title="Open attendee profile page">(Info)</a></u>
      </div>

      <div v-if="contacts.length" class="attendingmeets-modal-contacts d-flex flex-wrap align-items-center small mt-1">
        <ContactLinks :links="contacts" icons />
      </div>

      <div v-if="parents.length" class="attendingmeets-modal-parents d-flex flex-wrap align-items-center small mt-1">
        <i class="fas fa-home me-2 text-secondary" title="Parents / Guardians"></i>Parents:
        <span v-for="(parent, index) in parents" :key="index" class="d-inline-flex align-items-center me-3 my-1 flex-wrap">
          <u v-if="parent.id"><a :href="`/persons/attendee/${parent.id}`" target="_blank" class="attendee-info-link text-secondary fw-semibold me-1" title="Open parent profile page">{{ parent.name }}:</a></u>
          <span v-else class="fw-semibold text-secondary me-1">{{ parent.name }}:</span>
          <ContactLinks v-if="parent.contacts.length" :links="parent.contacts" />
          <span v-else class="text-muted me-2">(no contacts)</span>
        </span>
      </div>

      <div v-if="siblings.length" class="attendingmeets-modal-siblings mt-2 pt-1 border-top">
        <div class="text-muted small fw-semibold mb-1"><i class="fas fa-user-friends me-1"></i>Siblings:</div>
        <div
          v-for="(sibling, index) in siblings"
          :key="index"
          class="attendingmeets-sibling-item text-truncate"
          :title="`${sibling.name} (${sibling.attending ? 'Attending' : 'Not attending'})`"
        >
          <u
            class="sibling-search-link"
            :class="sibling.attending ? 'text-success fw-semibold' : 'text-muted'"
            role="button"
            title="Click to search this sibling in the roster"
            @click.prevent="emit('search', sibling.name)"
          >• {{ sibling.name }}</u>{{ ' ' }}<u v-if="sibling.id"><a :href="`/persons/attendee/${sibling.id}`" target="_blank" class="attendee-info-link small" title="Open sibling profile page">(Info)</a></u>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/** Who the enrollment dialog is about: photo, contacts, parents' contacts and siblings. */
import { computed } from 'vue';
import ContactLinks from './ContactLinks.vue';
import { contactLinks } from '../composables/contacts';

const props = defineProps<{ attendee: any }>();
const emit = defineEmits<{ (e: 'search', name: string): void }>();

const contacts = computed(() => contactLinks(props.attendee.infos_contacts, props.attendee.contacts));
const parents = computed(() =>
  (Array.isArray(props.attendee.parents) ? props.attendee.parents : []).map((parent: any) => ({
    id: parent.id || '',
    name: parent.name || 'Parent',
    contacts: contactLinks(parent.infos_contacts, parent.contacts),
  })));
const siblings = computed<any[]>(() => (Array.isArray(props.attendee.siblings) ? props.attendee.siblings : []));
</script>
