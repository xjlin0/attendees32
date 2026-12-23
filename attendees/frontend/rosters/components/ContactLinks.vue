<template>
  <template v-for="(contact, index) in links" :key="index">
    <a
      v-if="contact.kind === 'email'"
      :href="`mailto:${contact.value}`"
      class="text-decoration-none text-primary me-2 d-inline-flex align-items-center"
      :title="`Send email: ${contact.value}`"
    ><i v-if="icons" class="fas fa-envelope me-1 text-secondary"></i>{{ contact.value }}</a>
    <span v-else-if="contact.kind === 'phone'" class="d-inline-flex align-items-center me-2">
      <a :href="`tel:${contact.phone}`" class="text-decoration-none text-primary me-1" :title="`Call: ${contact.value}`">
        <i v-if="icons" class="fas fa-phone me-1 text-secondary"></i>{{ contact.value }}
      </a>
      <a
        :href="`sms:${contact.phone}`"
        class="text-decoration-none text-success d-inline-flex align-items-center"
        :title="`Send text: ${contact.value}`"
      ><i class="fas fa-comment me-1 text-success"></i>text</a>
    </span>
    <span v-else class="text-muted me-2">{{ contact.value }}</span>
  </template>
</template>

<script setup lang="ts">
import type { ContactLink } from '../composables/contacts';

defineProps<{ links: ContactLink[]; icons?: boolean }>();
</script>
