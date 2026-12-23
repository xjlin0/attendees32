<template>
  <DxPopup
    id="signature-canvas-popup"
    v-model:visible="visible"
    :max-width="400"
    width="95%"
    :height="200"
    :title="title"
    :show-title="true"
    :drag-enabled="false"
    :hide-on-outside-click="false"
    :show-close-button="false"
    :position="POSITION"
    @shown="onShown"
    @hiding="onHiding"
  >
    <DxToolbarItem widget="dxButton" toolbar="bottom" location="before" :options="signButton" />
    <DxToolbarItem widget="dxButton" toolbar="bottom" location="after" :options="clearButton" />
    <DxToolbarItem widget="dxButton" toolbar="bottom" location="after" :options="cancelButton" />
    <div style="width: 100%; height: 100px;">
      <canvas ref="canvas" class="signature" style="width: 100%; height: 100px;"></canvas>
    </div>
  </DxPopup>
</template>

<script setup lang="ts">
/** Collects a signature for meets that require one to check in or out. */
import { ref } from 'vue';
import { DxPopup, DxToolbarItem } from 'devextreme-vue/popup';
import notify from 'devextreme/ui/notify';
import SignaturePad from 'signature_pad';
import type { SignatureRequest } from '../composables/useAttendanceLogic';
import { WARNING_NOTIFY_TIME } from '../composables/useLookups';

const POSITION = { my: 'center', at: 'center' };

const visible = ref(false);
const title = ref('Sign here');
const canvas = ref<HTMLCanvasElement | null>(null);
let pad: SignaturePad | null = null;
let onSign: SignatureRequest['onSign'] | null = null;

const setEditing = (editing: boolean) => {
  if ((window as any).Attendees?.utilities) (window as any).Attendees.utilities.editingEnabled = editing;
};

const onShown = () => {
  setEditing(true);
  const element = canvas.value;
  if (!element) return;
  element.width = element.offsetWidth || 378;
  element.height = element.offsetHeight || 100;
  pad?.off();
  pad = new SignaturePad(element, { maxWidth: 2, backgroundColor: 'rgb(255,255,255)' });
  pad.clear();
};

const onHiding = () => setEditing(false);

const signButton = {
  icon: 'edit',
  text: 'Sign',
  type: 'default',
  onClick: async () => {
    if (!pad || pad.isEmpty()) {
      notify(
        { message: 'Signing requires signature!', position: { my: 'center', at: 'center', of: window as any } },
        'error',
        WARNING_NOTIFY_TIME,
      );
      return;
    }
    const encodedFile = pad.toDataURL('image/jpeg', 0.5);
    visible.value = false;
    const callback = onSign;
    onSign = null;
    if (callback) await callback(encodedFile);
    pad?.clear();
  },
};

const clearButton = {
  icon: 'clear',
  text: 'Clear signing',
  stylingMode: 'outlined',
  onClick: () => pad?.clear(),
};

const cancelButton = {
  text: 'Cancel',
  stylingMode: 'text',
  onClick: () => {
    visible.value = false;
    pad?.clear();
    onSign = null;
  },
};

const open = (request: SignatureRequest) => {
  title.value = request.title || 'Sign here';
  onSign = request.onSign;
  visible.value = true;
};

defineExpose({ open });
</script>
