<!-- The title line: name, merge chip, spinner and the page's actions. -->
<template>
  <div class="nav-buttons d-flex justify-content-between">
    <div class="d-flex">
      <h3 class="page-title">{{ title }}</h3>
      <button
        v-if="mergedCount"
        type="button"
        class="btn btn-sm btn-light border rounded-pill ms-2 align-self-center text-nowrap attendee-merge-chip"
        title="Records merged into this one"
        @click="$emit('showMerged')"
      >merged ×{{ mergedCount }}</button>
    </div>
    <div v-show="loading" class="spinner-border" role="status">
      <span class="sr-only">Loading...</span>
    </div>
    <div class="d-flex align-items-center form-actions">
      <div v-if="showCreateAttendee" class="dropdown">
        <button
          id="dropdownMenuButton"
          class="btn btn-outline-success btn-xs dropdown-toggle"
          type="button"
          data-bs-toggle="dropdown"
          aria-haspopup="true"
          aria-expanded="false"
        > +Add Person </button>
        <div class="dropdown-menu dropdown-menu-right" aria-labelledby="dropdownMenuButton">
          <a
            v-for="link in familyLinks"
            :key="link.key"
            class="dropdown-item add-new-attendee btn btn-outline-success btn-xs"
            role="button"
            :href="link.href"
            :title="link.title"
            target="_blank"
          >{{ link.text }}</a>
          <a
            class="dropdown-item add-new-attendee btn btn-outline-success btn-xs"
            title="add a new person WITHOUT families"
            role="button"
            href="new?familyName=without"
          >Add an unrelated person without families</a>
        </div>
      </div>
      <button
        v-if="canMerge && !isNew"
        type="button"
        class="btn btn-outline-secondary btn-xs attendee-merge-button"
        title="Merge this record with another record of the same person"
        @click="$emit('merge')"
      ><span class="fas fa-user-friends" aria-hidden="true"></span> Merge with another record…</button>
      <div
        v-if="!isNew"
        class="custom-switch button btn btn-outline-primary"
        title="Click toggle to switch editing modes of the entire page"
      >
        <input
          id="custom-control-edit-checkbox"
          type="checkbox"
          class="custom-control-input"
          :checked="editing"
          @click="$emit('toggle', $event)"
        />{{ ' ' }}
        <label class="custom-control-label" for="custom-control-edit-checkbox">Editing</label>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
export interface FamilyLink {
  key: number;
  familyId: string;
  href: string;
  title: string;
  text: string;
}

defineProps<{
  title: string;
  loading: boolean;
  mergedCount: number;
  showCreateAttendee: boolean;
  canMerge: boolean;
  isNew: boolean;
  editing: boolean;
  familyLinks: FamilyLink[];
}>();

defineEmits<{ merge: []; showMerged: []; toggle: [event: MouseEvent] }>();
</script>
