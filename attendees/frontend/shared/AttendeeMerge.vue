<!--
  Merging two records of one person, and undoing it. (Replaces static/js/persons/attendee_merge.js.)
  The server does the merge and takes no choices: the older record keeps its id and details, the
  newer record's fill its blanks, contacts of every kind are kept. What the coworker picks on the
  merge screen is written afterwards as an ordinary edit of the merged record.

  Usage
    import AttendeeMerge from '../shared/AttendeeMerge.vue';
    <AttendeeMerge ref="merge" @merged="onMerged" @unmerged="onUnmerged" />
    const merge = ref<InstanceType<typeof AttendeeMerge>>();

  Props
    grades?: string[] | Record<string, string>
      Grade names for the "fixed.grade" row. Default: read from the page's
      #organization-grade-converter json_script, which must be OUTSIDE #app (mounting empties #app).

  Exposed
    pick(record): void
      "Which record is the same person as <name>?": the search popup, then the merge screen.
      record = { id, first_name, last_name, infos: { names: { original } } }  (the attendee as the
      datagrid_data_attendee API returns it).
    confirm(oneId, otherId): Promise<void>
      The merge screen for two known attendee ids (e.g. "Merge 2 selected").
    undo(duplicateId): void
      "Undo this merge?" for a merged-away record.
    openList(source): void
      "Records merged into this one": shows a copy of the children of `source` (the server-rendered
      `div.attendee-merge-list`). Clicks on `button.attendee-unmerge-button[data-duplicate-id]`
      inside the popup call undo() and do not bubble further, so a page-level click handler for the
      same buttons elsewhere (the followed-link notice) does not fire a second time.
    notify(message, type = 'success' | 'error' | 'warning' | 'info'): void
      A toast in the middle of the window, as the merge screens use.

  Events
    merged(primaryId: string)     the merge and the picks are saved; the merged record has this id.
    unmerged(duplicateId: string) both records are back.

  What the legacy pages did on those events
    attendee update page: merged   -> window.location = `${attendeeUrn}${primaryId}?success=Merged into one record` (URL-encoded)
                          unmerged -> window.location = `${location.pathname}?success=Merge undone, both records are back` (URL-encoded)
    attending meets list: merged   -> grid.clearSelection(); grid.refresh(); merge.notify('Merged into one record', 'success')

  Errors are shown here (the server's reason, or a fallback). Who may merge is the page's gate.
-->
<template>
  <div class="attendee-merge">
    <template v-for="screen in screens" :key="screen.id">
      <DxPopup
        :visible="screen.visible"
        :title="screen.title"
        :width="screen.width"
        height="auto"
        max-height="90vh"
        :show-close-button="true"
        :toolbar-items="screen.toolbar"
        @update:visible="(visible: boolean) => (screen.visible = visible)"
        @hidden="remove(screen)"
      >
        <!-- One root element: DevExtreme moves it into the popup. -->
        <div v-if="screen.kind === 'picker'">
          <DxTextBox
            :value="screen.term"
            placeholder="Type a name"
            mode="search"
            styling-mode="outlined"
            value-change-event="input"
            @value-changed="(e: any) => search(screen, (e.value || '').trim())"
          />
          <div class="text-secondary small mt-2 mb-1">Pick the other record. You choose what the merged record keeps on the next screen.</div>
          <div>
            <div v-if="screen.results && !screen.results.length" class="text-secondary">No other record matches.</div>
            <DxList
              v-else-if="screen.results"
              :data-source="screen.results"
              height="auto"
              item-template="match"
              @item-click="(e: any) => chooseMatch(screen, e.itemData)"
            >
              <template #match="{ data }">
                <div>
                  <b>{{ matchLine(data).name }}</b>{{ matchLine(data).details.map((part) => ` · ${part}`).join('') }}<template v-if="matchLine(data).removed">{{ ' · ' }}<span class="text-secondary">deleted</span></template>
                </div>
              </template>
            </DxList>
          </div>
        </div>

        <div v-else-if="screen.kind === 'confirm'" style="font-size: 14px; max-height: calc(100vh - 220px); overflow-y: auto">
          <p class="mb-2">
            <b>{{ screen.preview.primary.name }}</b> (older record) and <b>{{ screen.preview.duplicate.name }}</b> (newer record)
            become one record. This is what it will keep.
          </p>
          <table class="table table-sm mb-2">
            <tbody>
              <tr><td colspan="2" class="pt-3 pb-1 fw-semibold merge-head">Different on the two records — choose one</td></tr>
              <tr v-for="row in screen.model.choose" :key="row.name">
                <th class="text-secondary fw-normal pe-3 align-top merge-field">{{ row.label }}</th>
                <td>
                  <label v-for="option in row.options" :key="option.side" class="form-check form-check-inline me-3 mb-0" style="cursor: pointer">
                    <input v-model="screen.picked[row.name]" class="form-check-input" type="radio" :name="row.name" :value="option.side">
                    {{ ' ' }}<span class="form-check-label"><span :class="{ 'text-secondary': option.value.blank }">{{ option.value.text }}</span></span>
                    {{ ' ' }}<span class="text-secondary small">{{ WHO[option.side] }}</span>
                  </label>
                </td>
              </tr>
              <tr v-if="!screen.model.choose.length"><td colspan="2" class="text-secondary small">Nothing differs.</td></tr>

              <tr><td colspan="2" class="pt-3 pb-1 fw-semibold merge-head">Contacts from both — kept</td></tr>
              <tr v-for="kind in screen.model.contacts" :key="kind.label">
                <th class="text-secondary fw-normal pe-3 align-top merge-field">{{ kind.label }}</th>
                <td>
                  <div v-for="line in kind.lines" :key="line.key" class="mb-1">
                    {{ line.value }} <span class="text-secondary small">{{ line.note }}</span>
                  </div>
                </td>
              </tr>
              <tr v-if="!screen.model.contacts.length"><td colspan="2" class="text-secondary small">No contacts on either.</td></tr>
              <tr><td colspan="2" class="text-secondary small pb-2">A stale number or address is removed on the merged record afterwards, like any other edit.</td></tr>

              <tr><td colspan="2" class="pt-3 pb-1 fw-semibold merge-head">Only on one record — kept</td></tr>
              <tr v-for="row in screen.model.one" :key="row.name">
                <th class="text-secondary fw-normal pe-3 align-top merge-field">{{ row.label }}</th>
                <td>
                  <span :class="{ 'text-secondary': row.value.blank }">{{ row.value.text }}</span>
                  {{ ' ' }}<span class="text-secondary small">{{ WHO[row.from] }}</span>
                </td>
              </tr>
              <tr v-if="!screen.model.one.length"><td colspan="2" class="text-secondary small">Nothing.</td></tr>

              <tr><td colspan="2" class="pt-3 pb-1 fw-semibold merge-head">Same on both</td></tr>
              <tr v-for="row in screen.model.same" :key="row.name">
                <th class="text-secondary fw-normal pe-3 align-top merge-field">{{ row.label }}</th>
                <td><span :class="{ 'text-secondary': row.value.blank }">{{ row.value.text }}</span></td>
              </tr>
              <tr v-if="!screen.model.same.length"><td colspan="2" class="text-secondary small">Nothing.</td></tr>

              <tr><td colspan="2" class="pt-3 pb-1 fw-semibold merge-head">Moves over from the newer record as it is</td></tr>
              <tr v-for="row in screen.model.moves" :key="row.label">
                <th class="text-secondary fw-normal pe-3 align-top merge-field">{{ row.label }}</th>
                <td>{{ row.text }}</td>
              </tr>
            </tbody>
          </table>
          <p class="mb-0 text-secondary">
            Merge makes one record, then applies what you picked above. The merged record keeps the older record's link;
            the other link opens it too. You can undo this once.
          </p>
        </div>

        <div v-else-if="screen.kind === 'undo'" style="font-size: 14px">
          <p class="mb-1">Both records come back as they were before the merge.</p>
          <p class="mb-1">Groups, attendance and family added since stay on this record. Details edited since go back to what they were.</p>
          <p class="mb-0">This can be done once.</p>
        </div>

        <div v-else :ref="(element) => fillList(screen, element as HTMLElement | null)" @click="onListClick" />
      </DxPopup>
    </template>
  </div>
</template>

<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import { DxPopup } from 'devextreme-vue/popup';
import { DxTextBox } from 'devextreme-vue/text-box';
import { DxList } from 'devextreme-vue/list';
import toast from 'devextreme/ui/notify';
import {
  WHO, fetchDivisions, gradesFromPage, matchLine, mergeRecords, picksFrom, previewMerge, reason,
  screenModel, searchRecords, unmergeRecord, type MergePreview, type Side,
} from './mergeLogic';

export interface MergeRecord {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  infos: { names: { original?: string } };
}

const props = defineProps<{ grades?: string[] | Record<string, string> }>();
const emit = defineEmits<{ merged: [primaryId: string]; unmerged: [duplicateId: string] }>();

interface Screen {
  id: number;
  kind: 'picker' | 'confirm' | 'undo' | 'list';
  visible: boolean;
  title: string;
  width: number;
  toolbar: any[];
  // picker
  term: string;
  results: any[] | null;
  latest: number;
  recordId: string;
  // confirm
  preview: MergePreview;
  model: ReturnType<typeof screenModel>;
  picked: Record<string, Side>;
  // list
  source: Element | null;
}

const screens = reactive<Screen[]>([]);
let ids = 0;
let divisions: Record<string, string> | null = null;

/** Adds a popup on top; it leaves the list once it has hidden. */
function show(screen: Partial<Screen> & Pick<Screen, 'kind' | 'title' | 'width'>): Screen {
  screens.push({ toolbar: markRaw([]), ...screen, id: ++ids, visible: true } as Screen);
  return screens[screens.length - 1];
}

function remove(screen: Screen) {
  const index = screens.findIndex((each) => each.id === screen.id);
  if (index >= 0) screens.splice(index, 1);
}

function notify(message: string, type: 'success' | 'error' | 'warning' | 'info') {
  toast({ message, position: { my: 'center', at: 'center', of: window } }, type, type === 'error' ? 5000 : 2500);
}

const button = (options: Record<string, unknown>) => ({ toolbar: 'bottom', location: 'after', widget: 'dxButton', options });

/** The bottom bar of a screen that writes: the action, disabled while it runs, and Cancel. */
function actionBar(screen: () => Screen, action: Record<string, unknown>, run: () => Promise<void>, fallback: string) {
  return markRaw([
    button({
      ...action,
      type: 'default',
      stylingMode: 'contained',
      onClick: async (e: any) => {
        e.component.option('disabled', true);
        try {
          await run();
        } catch (error) {
          e.component.option('disabled', false);
          notify(reason(error, fallback), 'error');
        }
      },
    }),
    button({ text: 'Cancel', stylingMode: 'outlined', onClick: () => { screen().visible = false; } }),
  ]);
}

///////////////////////  The picker: which record is the same person?  ///////////////////////

function pick(record: MergeRecord) {
  const term = record.first_name || record.last_name || '';
  const screen = show({
    kind: 'picker',
    title: `Which record is the same person as ${record.infos.names.original}?`,
    width: 640,
    recordId: record.id,
    term,
    results: null,
    latest: 0,
  });
  search(screen, term.trim());
}

async function search(screen: Screen, term: string) {
  const latest = ++screen.latest; // searches answer out of order; only the newest one is shown
  if (!term) {
    screen.results = null;
    return;
  }
  try {
    const result = await searchRecords(term);
    if (latest !== screen.latest) return;
    screen.results = result.data.filter((row: any) => row.id !== screen.recordId);
  } catch (error) {
    console.warn('Merge search failed:', error);
  }
}

function chooseMatch(screen: Screen, row: { id: string }) {
  screen.visible = false;
  confirm(screen.recordId, row.id);
}

///////////////////////  The merge screen  ///////////////////////

async function confirm(oneId: string, otherId: string) {
  let preview: MergePreview;
  try {
    const [answer, names] = await Promise.all([
      previewMerge(oneId, otherId),
      divisions ? Promise.resolve(divisions) : fetchDivisions(),
    ]);
    preview = answer;
    divisions = Object.keys(names).length ? names : null;
    showMerge(preview, names);
  } catch (error) {
    notify(reason(error, 'Could not read the two records.'), 'error');
  }
}

function showMerge(preview: MergePreview, names: Record<string, string>) {
  const model = screenModel(preview, names, props.grades ?? gradesFromPage());
  const screen: Screen = show({
    kind: 'confirm',
    title: 'Merge into one record',
    width: 820,
    preview,
    model,
    picked: Object.fromEntries(model.choose.map((row) => [row.name, 'primary' as Side])),
    toolbar: actionBar(
      () => screen,
      { text: 'Merge', icon: 'group' },
      async () => {
        await mergeRecords(preview, picksFrom(preview, screen.picked));
        screen.visible = false;
        emit('merged', preview.primary.id);
      },
      'The merge did not go through.',
    ),
  });
}

///////////////////////  Undo  ///////////////////////

function undo(duplicateId: string) {
  const screen: Screen = show({
    kind: 'undo',
    title: 'Undo this merge?',
    width: 560,
    toolbar: actionBar(
      () => screen,
      { text: 'Undo merge', icon: 'undo' },
      async () => {
        await unmergeRecord(duplicateId);
        screen.visible = false;
        emit('unmerged', duplicateId);
      },
      'The merge could not be undone.',
    ),
  });
}

///////////////////////  The list behind the "merged" chip  ///////////////////////

function openList(source: Element | null) {
  show({ kind: 'list', title: 'Records merged into this one', width: 760, source: source && markRaw(source) });
}

function fillList(screen: Screen, element: HTMLElement | null) {
  if (element && !element.hasChildNodes() && screen.source) {
    element.append(...Array.from(screen.source.childNodes, (node) => node.cloneNode(true)));
  }
}

function onListClick(event: MouseEvent) {
  const unmerge = (event.target as Element).closest<HTMLElement>('button.attendee-unmerge-button');
  if (!unmerge?.dataset.duplicateId) return;
  event.stopPropagation();
  undo(unmerge.dataset.duplicateId);
}

defineExpose({ pick, confirm, undo, openList, notify });
</script>

<style scoped>
.merge-field { white-space: nowrap; width: 11em; }
.merge-head { border-bottom: 2px solid #dee2e6; }
</style>
