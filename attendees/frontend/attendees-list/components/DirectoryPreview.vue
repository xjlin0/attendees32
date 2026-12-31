<!-- The popup showing an attendee's family as the printed directory would (server-rendered HTML). -->
<template>
  <DxPopup
    id="directory-preview-popup"
    :visible="visible"
    :title="title"
    :max-width="900"
    width="95%"
    :height="350"
    container=".dataAttendees"
    :show-title="true"
    :resize-enabled="true"
    :hide-on-outside-click="true"
    :drag-enabled="true"
    :position="position"
    @update:visible="visible = $event"
    @shown="scrollView?.instance.scrollTo(0)"
  >
    <!--
      DevExtreme moves these elements into its own content areas once, so they are updated in place; a keyed or
      conditional element added later would land outside the popup.
    -->
    <DxScrollView ref="scrollView" id="scroll-view" height="100%" width="100%">
      <div v-html="content"></div>
    </DxScrollView>
  </DxPopup>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxPopup } from 'devextreme-vue/popup';
import { DxScrollView } from 'devextreme-vue/scroll-view';
import { request } from '../../shared/http';

const emit = defineEmits<{ busy: [busy: boolean] }>();

const position = { at: 'center', my: 'center' };
const visible = ref(false);
const title = ref('Directory Preview');
const content = ref('');
const scrollView = ref<any>(null);

// Only the latest click may fill the popup: a slower, earlier answer is another family's.
let latest = 0;

const PREVIEW_PATH = '/persons/directory_preview/';

/** The answer is shown as HTML, so only our own preview page may give it, whatever preview_url the meet has. */
function previewAddress(url: string): string {
  const { origin, pathname, search } = new URL(url, window.location.href);
  if (origin !== window.location.origin || !pathname.startsWith(PREVIEW_PATH)) throw new Error(`not a preview: ${url}`);
  return pathname + search;
}

async function open(url: string, fullName: string) {
  const click = ++latest;
  title.value = `Directory preview for ${fullName}`;
  let html = 'Sorry the preview cannot be loaded';
  emit('busy', true);
  try {
    html = await request<string>(previewAddress(url), {
      headers: { Accept: 'text/html, */*; q=0.01' },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    console.log('loading directory preview error, here is error: ', error);
  } finally {
    emit('busy', false);
  }
  if (click !== latest) return;
  content.value = html;
  visible.value = true;
}

defineExpose({ open });
</script>
