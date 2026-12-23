<template>
  <DxPopup
    v-model:visible="visible"
    :max-width="400"
    width="95%"
    :height="200"
    container=".roster-container"
    :title="title"
    :show-title="true"
    :drag-enabled="false"
    :hide-on-outside-click="false"
    :show-close-button="false"
    :position="position"
    :toolbar-items="toolbarItems"
    :on-shown="startPad"
  >
    <div style="width: 100%; height: 100%">
      <canvas ref="canvas" class="signature" style="width: 100%; height: 100px"></canvas>
    </div>
  </DxPopup>
</template>

<script setup lang="ts">
/** The one drawing surface of the application: a parent signs for a child on the way in or out. */
import { onBeforeUnmount, ref } from 'vue';
import { DxPopup } from 'devextreme-vue/popup';
import SignaturePad from 'signature_pad';
import { centeredNotify } from '../../shared/attendanceApi';

const visible = ref(false);
const title = ref('Sign here');
const canvas = ref<HTMLCanvasElement | null>(null);
const position = { at: 'center', my: 'center' };
let pad: SignaturePad | null = null;
let onSign: ((encodedFile: string) => void) | null = null;
let onCancel: (() => void) | null = null;

function startPad() {
  const surface = canvas.value;
  if (!surface) return;
  surface.width = surface.offsetWidth || 378;
  surface.height = surface.offsetHeight || 100;
  pad?.off();
  pad = new SignaturePad(surface, { maxWidth: 2, backgroundColor: 'rgb(255,255,255)' });
  pad.clear();
  // The browser suite asks the pad whether a stroke landed.
  const attendees = ((window as any).Attendees ||= {});
  attendees.roster = { signaturePad: pad };
}

function close() {
  visible.value = false;
  pad?.clear();
  onSign = onCancel = null;
}

const toolbarItems = [
  {
    widget: 'dxButton',
    toolbar: 'bottom',
    location: 'before',
    options: {
      icon: 'edit',
      text: 'Sign',
      onClick: () => {
        if (!pad || pad.isEmpty()) {
          centeredNotify('Signing requires signature!', 'error', 3000);
          return;
        }
        const encodedFile = pad.toDataURL('image/jpeg', 0.5);
        const signed = onSign;
        close();
        signed?.(encodedFile);
      },
    },
  },
  {
    widget: 'dxButton',
    toolbar: 'bottom',
    location: 'after',
    options: { icon: 'clear', text: 'Clear signing', onClick: () => pad?.clear() },
  },
  {
    widget: 'dxButton',
    toolbar: 'bottom',
    location: 'after',
    options: {
      text: 'Cancel',
      onClick: () => {
        onCancel?.();
        close();
      },
    },
  },
];

function open(options: { title: string; onSign: (encodedFile: string) => void; onCancel: () => void }) {
  title.value = options.title || 'Sign here';
  onSign = options.onSign;
  onCancel = options.onCancel;
  visible.value = true;
}

onBeforeUnmount(() => pad?.off());

defineExpose({ open });
</script>

<style scoped>
/* The bundle has one stylesheet for every page; keep the multi-date rosters' dashed pad off this one. */
canvas.signature.signature {
  border: 0;
  cursor: auto;
}
</style>
