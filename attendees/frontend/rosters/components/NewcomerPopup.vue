<template>
  <DxPopup
    id="roster-newcomer-popup"
    v-model:visible="visible"
    :width="width"
    :min-width="320"
    height="auto"
    :show-title="true"
    title="Newcomer Added"
    :show-close-button="true"
    :drag-enabled="true"
    :wrapper-attr="WRAPPER_ATTR"
  >
    <div>
      <div v-if="newcomer" class="newcomer-card-body p-2">
        <div class="d-flex align-items-center mb-3">
          <div class="avatar-circle bg-success-subtle text-success border border-success-subtle rounded-circle d-flex align-items-center justify-content-center me-3" style="width: 42px; height: 42px; font-weight: bold; font-size: 1.1em;">
            <i class="fas fa-user-check"></i>
          </div>
          <div class="flex-grow-1 overflow-hidden">
            <div class="fw-bold text-truncate fs-6" :title="newcomer.name">
              <u v-if="attendeeId"><a :href="`/persons/attendee/${attendeeId}`" target="_blank" class="attendee-info-link me-1" title="Click to open a new page of attendee info">(Info)</a></u>{{ newcomer.name }}
            </div>
            <div class="text-muted small">{{ newcomer.gender || '' }}<template v-if="gradeText"> · {{ gradeText }}</template></div>
          </div>
        </div>

        <div class="mb-3 p-2 bg-light rounded border">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <span class="text-secondary small"><i class="fas fa-calendar-check me-1"></i>Meet:</span>
            <span class="fw-semibold small">{{ newcomer.meetName || newcomer.meetSlug || 'Unknown' }}</span>
          </div>
          <div class="d-flex justify-content-between align-items-center mb-1">
            <span class="text-secondary small"><i class="fas fa-user-tag me-1"></i>Character:</span>
            <span class="fw-semibold small">{{ newcomer.character || 'Attendee' }}</span>
          </div>
          <div class="d-flex justify-content-between align-items-center mb-1">
            <span class="text-secondary small"><i class="fas fa-users me-1"></i>Team:</span>
            <span class="fw-semibold small">{{ newcomer.team || 'Unassigned' }}</span>
          </div>
          <div class="d-flex justify-content-between align-items-center">
            <span class="text-secondary small"><i class="fas fa-check-circle me-1 text-success"></i>Status:</span>
            <span class="badge bg-success-subtle text-success border border-success"><i class="fas fa-check me-1"></i>Checked In</span>
          </div>
        </div>

        <div class="d-grid gap-2">
          <button type="button" class="btn btn-outline-primary btn-sm btn-locate-in-roster" @click="locate">
            <i class="fas fa-search me-1"></i>Locate in Roster
          </button>
          <button type="button" class="btn btn-secondary btn-sm btn-close-newcomer-card" @click="visible = false">
            Close
          </button>
        </div>
      </div>
    </div>
  </DxPopup>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { DxPopup } from 'devextreme-vue/popup';

const emit = defineEmits<{ (e: 'locate', newcomer: any): void }>();

const WRAPPER_ATTR = { class: 'newcomer-card-popup' };
const popupWidth = () => (window.innerWidth < 768 ? '80%' : '30%');

const visible = ref(false);
const width = ref(popupWidth());
const newcomer = shallowRef<any>(null);

const attendeeId = computed(() => newcomer.value?.attendee_id || newcomer.value?.id);
const gradeText = computed(() => {
  const grade = newcomer.value?.grade;
  if (grade === '' || grade === undefined || grade === null) return '';
  return (window as any).Attendees?.utilities?.gradeNames?.[grade] || `Grade ${grade}`;
});

const onResize = () => {
  if (visible.value) width.value = popupWidth();
};
window.addEventListener('resize', onResize);
onBeforeUnmount(() => window.removeEventListener('resize', onResize));

const open = (info: any) => {
  if (!info) return;
  newcomer.value = info;
  width.value = popupWidth();
  visible.value = true;
};

const locate = () => {
  visible.value = false;
  emit('locate', newcomer.value);
};

defineExpose({ open });
</script>
