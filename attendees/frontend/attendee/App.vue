<!--
  The page of one attendee: view and edit (/persons/attendee/<id>, /self) or create (/new).
  The merge notices and list are server markup outside this app; their buttons are handled here.
-->
<template>
  <Teleport to=".attendee-page-header">
    <PageHeader
      :title="title"
      :loading="page.state.loading"
      :merged-count="Number(dataset.mergedCount || 0)"
      :show-create-attendee="!!dataset.showCreateAttendee"
      :can-merge="!!dataset.canMerge"
      :is-new="page.isNew"
      :editing="page.state.editing"
      :family-links="familyLinks"
      @toggle="toggleEditing"
      @merge="pickMerge"
      @show-merged="showMerged"
    />
  </Teleport>

  <AttendeeForm
    v-if="formData"
    ref="form"
    :page="page"
    :form-data="formData"
    :model="model"
    :family-id="familyId"
    :join="join"
    @open-place="(button) => placePopup?.open(button)"
    @open-family="(family) => familyPopup?.open(family)"
    @open-attending="(id) => attendingPopup?.open(id)"
    @add-contact="contactPopup?.open()"
    @drawn="restoreFamilyDropDown"
    @meets="(found) => (meets = found)"
  />
  <form v-else id="attendee-update-form" method="POST" @submit.prevent>
    <div class="datagrid-attendee-update"></div>
  </form>

  <AttendingPopup ref="attendingPopup" :page="page" @saved="attendingSaved" @deleted="attendingDeleted" />
  <ContactPopup ref="contactPopup" :page="page" @saved="(contacts) => form?.showContacts(contacts)" />
  <PlacePopup
    ref="placePopup"
    :page="page"
    @saved="(button, place) => placeSaved(model.lines, button, place)"
    @deleted="(button) => removeButton(model.lines, button)"
    @find-neighbors="(placeId, addressRaw) => neighbors?.open(placeId, addressRaw, page.attendeeId)"
  />
  <FamilyAttrPopup
    ref="familyPopup"
    :page="page"
    :defaults="familyDefaults"
    :families="() => families"
    @saved="familySaved"
    @deleted="familyDeleted"
  />
  <NearestNeighbors ref="neighbors" :available-meets="meets" />
  <AttendeeMerge ref="merge" @merged="onMerged" @unmerged="onUnmerged" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import AttendeeMerge from '../shared/AttendeeMerge.vue';
import NearestNeighbors, { type NeighborMeet } from '../shared/NearestNeighbors.vue';
import AttendeeForm from './components/AttendeeForm.vue';
import AttendingPopup from './components/AttendingPopup.vue';
import ContactPopup from './components/ContactPopup.vue';
import type { FamilyButton } from './components/FamilyButtons.vue';
import FamilyAttrPopup from './components/FamilyAttrPopup.vue';
import PageHeader, { type FamilyLink } from './components/PageHeader.vue';
import PlacePopup from './components/PlacePopup.vue';
import type { FormModel } from './formModel';
import { attendingButtons, attendingsById } from './logic/attendings';
import { familiesOf, newMemberLink, type Family } from './logic/families';
import { adoptFamily, nextKey, placeLines, placeSaved, removeButton } from './logic/places';
import { withoutParam } from './logic/url';
import { createPage, toast } from './page';

const props = defineProps<{ dataset: DOMStringMap }>();
const page = createPage(props.dataset);
const dataset = page.dataset;

const title = ref('Fetching attendee details ...');
const familyLinks = ref<FamilyLink[]>([]);
const model = reactive<FormModel>({ lines: [], familyButtons: [], attendingButtons: [], grantedPasts: [] });
/** Shallow: the form owns and mutates the object. Set once there is something to show. */
const formData = shallowRef<Record<string, any> | null>(null);
const meets = shallowRef<NeighborMeet[] | null>(null);

const form = ref<InstanceType<typeof AttendeeForm> | null>(null);
const attendingPopup = ref<InstanceType<typeof AttendingPopup> | null>(null);
const contactPopup = ref<InstanceType<typeof ContactPopup> | null>(null);
const placePopup = ref<InstanceType<typeof PlacePopup> | null>(null);
const familyPopup = ref<InstanceType<typeof FamilyAttrPopup> | null>(null);
const neighbors = ref<InstanceType<typeof NearestNeighbors> | null>(null);
const merge = ref<InstanceType<typeof AttendeeMerge> | null>(null);

const urlParams = new URLSearchParams(page.isNew ? window.location.search : '');
const familyId = urlParams.get('familyId');
const join = {
  meetId: urlParams.get('joinMeetId'),
  meetName: urlParams.get('joinMeetName'),
  gathering: urlParams.get('joinGathering'),
};

/** What "New family" starts from. One object: the popup keeps what was typed in it. */
const familyDefaults: Record<string, any> = {
  display_order: 0,
  attendees: [page.attendeeId],
  division: 0,
  display_name: '',
};
/** The families the person belongs to, for the "add a member" links and the family popup. */
let families: Family[] = [];
let attendings: Record<string, any> = {};

/* ---- "add a member to a family" ---- */

const familyDropDown = () => form.value?.instance()?.getEditor('add_new_attendee');

const offerFamilies = () => {
  if (!families.length) return;
  familyDropDown()?.option({ disabled: false, dataSource: families, hint: 'Select a family to add a new member' });
};

/** A screen size change redraws the form, losing what was set on the dropdown. */
const restoreFamilyDropDown = () => {
  offerFamilies();
  if (page.state.switched && !page.state.editing) familyDropDown()?.option('disabled', true);
};

const addLinks = (added: Family[]) => {
  familyLinks.value.push(...added.map((family) => ({ key: nextKey(), ...newMemberLink(family) })));
};

const familySaved = (family: any, isNew: boolean, button: FamilyButton | null) => {
  if (isNew) {
    families.push(family);
    addLinks([family]);
    adoptFamily(model.lines, family, dataset.familyContenttypeId);
    offerFamilies();
  }
  if (button) button.name = family.display_name;
  else model.familyButtons.unshift({ key: nextKey(), id: family.id, name: family.display_name });
  page.grids.family?.refresh();
};

const familyDeleted = (button: FamilyButton) => {
  families = families.filter((family) => family.id !== button.id);
  familyLinks.value = familyLinks.value.filter((link) => link.familyId !== button.id);
  familyDropDown()?.option('dataSource', families);
  if (!families.length) {
    familyDropDown()?.option({
      text: '+New family member',
      hint: 'Need at least one family to add family members',
      disabled: true,
    });
  }
  page.grids.family?.refresh();
  page.grids.relationship?.refresh();
  model.lines = model.lines.filter((line) => !line.cssClass.split(' ').includes(button.id));
  model.familyButtons = model.familyButtons.filter((family) => family.id !== button.id);
};

/* ---- attendings ---- */

const showAttendings = () => {
  model.attendingButtons = attendingButtons(Object.values(attendings), page.record.infos.names.original);
};

const attendingSaved = (saved: any) => {
  saved.attending_id = saved.id;
  attendings[saved.id] = saved;
  showAttendings();
};

const attendingDeleted = (attendingId: string) => {
  // only the button goes: saving another attending brings it back until the page is reloaded
  model.attendingButtons = model.attendingButtons.filter((button) => button.id !== attendingId);
  page.grids.attendingMeet?.refresh();
};

/* ---- the editing switch ---- */

const toggleEditing = (event: MouseEvent) => {
  // like Enter and the merge button below, the switch does nothing until the record is here
  if (!formData.value) return event.preventDefault();
  const box = event.target as HTMLInputElement;
  if (window.confirm('Are you sure to toggle editing mode?')) page.state.editing = box.checked;
  else event.preventDefault(); // leaves the switch as it was
  page.state.switched = true;
  if (!page.state.editing) familyDropDown()?.option('disabled', true);
  else if (families.length) familyDropDown()?.option('disabled', false);
};

/** Enter must not submit; saving is a button. */
const onEnter = (event: KeyboardEvent) => {
  if (event.keyCode !== 13) return;
  toast('Click the "Save Attendee" button to save data', 'warning', 1000);
  event.preventDefault();
};

/* ---- merge ---- */

const pickMerge = () => {
  if (formData.value) merge.value?.pick(page.record);
};

const showMerged = () => merge.value?.openList(document.querySelector('div.attendee-merge-list')!);
const reloadWith = (path: string, message: string) => {
  window.location.href = `${path}?success=${encodeURIComponent(message)}`;
};
const onMerged = (primaryId: string) => reloadWith(`${dataset.attendeeUrn}${primaryId}`, 'Merged into one record');
const onUnmerged = () => reloadWith(window.location.pathname, 'Merge undone, both records are back');

const onBodyClick = (event: MouseEvent) => {
  const button = (event.target as Element).closest<HTMLElement>('button.attendee-unmerge-button');
  if (button) merge.value?.undo(button.dataset.duplicateId!);
};

/* ---- start ---- */

const showSuccessParam = () => {
  const { pathname, search, hash } = window.location;
  const rest = withoutParam(search, 'success');
  if (!rest) return;
  window.history.replaceState(null, '', pathname + rest.search + hash);
  if (rest.value) toast(rest.value, 'success', 2500);
};

const startNew = () => {
  const familyName = urlParams.get('familyName');
  const heading = `New person ${familyName ? familyName + ' family' : ''}`;
  title.value = `${heading}: more data can be entered after save`;
  window.top!.document.title = heading;
  page.record = {
    infos: {
      names: {},
      fixed: { mobility: 2 },
      progressions: {},
      contacts: {},
      emergency_contacts: {},
      schedulers: {},
      updating_attendees: {},
    },
  };
  formData.value = {};
};

const load = async () => {
  let record: any;
  try {
    record = await page.api(page.attendeeUrl);
  } catch (error) {
    console.log('Failed to fetch data of the attendee, error: ', error);
    return;
  }
  const name = record.infos.names.original;
  page.record = record;
  title.value = (record.is_removed ? 'Deleted record of ' : 'Details of ') + name;
  window.top!.document.title = name;

  model.lines = placeLines(record, {
    attendeeId: page.attendeeId,
    attendeeContentType: parseInt(dataset.attendeeContenttypeId, 10),
    familyContentType: dataset.familyContenttypeId,
    canAddPersonalAddress: !!dataset.canAddPersonalAddress,
  });
  families = familiesOf(record);
  model.familyButtons = families.map((family) => ({ key: nextKey(), id: family.id, name: family.display_name }));
  addLinks(families);
  attendings = attendingsById(record.attendingmeets || []);
  showAttendings();
  familyDefaults.division = record.division;
  familyDefaults.display_name = name + ' family';

  formData.value = record;
  window.addEventListener('keydown', onEnter);
};

onMounted(() => {
  showSuccessParam();
  document.body.addEventListener('click', onBodyClick);
  if (page.isNew) startNew();
  else load();
});

onBeforeUnmount(() => {
  document.body.removeEventListener('click', onBodyClick);
  window.removeEventListener('keydown', onEnter);
});
</script>
