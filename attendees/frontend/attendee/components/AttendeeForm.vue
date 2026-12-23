<!-- The page's form: the record's fields, its related blocks, and the save / delete buttons. -->
<template>
  <form id="attendee-update-form" ref="formElement" method="POST" @submit.prevent>
    <input type="hidden" name="attendee-id" :value="page.attendeeId" />
    <input type="hidden" name="csrfmiddlewaretoken" :value="token" />
    <DxForm
      ref="form"
      class="datagrid-attendee-update"
      :read-only="!page.state.editing"
      :form-data="formData"
      :col-count="24"
      :show-validation-summary="true"
      :items="items"
      @content-ready="onContentReady"
      @field-data-changed="onFieldDataChanged"
    >
      <template #photo="{ data }">
        <PhotoField :page="page" :url="data.editorOptions?.value" :photo="photo" />
      </template>
      <template #photoUploader>
        <div>
          <DxFileUploader
            id="dxfu1"
            name="photo"
            :disabled="!page.state.editing"
            select-button-text="Select photo"
            accept="image/*;capture=camera"
            invalid-file-extension-message=""
            :multiple="false"
            upload-mode="useForm"
            @value-changed="onPhotoChosen"
          />
        </div>
      </template>
      <template #phone1="{ data }">
        <PhoneField
          id="attendee-mainform-phone1"
          :page="page"
          :data-field="data.dataField"
          :stored="data.editorOptions?.value"
          :form="data.component"
          :typed="typedPhones"
        />
      </template>
      <template #phone2="{ data }">
        <PhoneField
          id="attendee-mainform-phone2"
          :page="page"
          :data-field="data.dataField"
          :stored="data.editorOptions?.value"
          :form="data.component"
          :typed="typedPhones"
        />
      </template>
      <template #duplicates>
        <DuplicatesGrid :page="page" :typed-names="typedNames" />
      </template>
      <template #places>
        <PlacesList :page="page" :lines="model.lines" @open="(button) => $emit('openPlace', button)" />
      </template>
      <template #familyButtons>
        <FamilyButtons :page="page" :families="model.familyButtons" @open="(family) => $emit('openFamily', family)" />
      </template>
      <template #familyGrid>
        <FolkAttendeeGrid :page="page" :category-id="0" @schedulers-changed="changeSchedulers" />
      </template>
      <template #relationshipGrid>
        <FolkAttendeeGrid :page="page" :category-id="25" @schedulers-changed="changeSchedulers" />
      </template>
      <template #educationGrid>
        <PastGrid :page="page" type="education" @past-button="setPastButton" />
      </template>
      <template #statusGrid>
        <PastGrid :page="page" type="status" @past-button="setPastButton" />
      </template>
      <template #noteGrid>
        <PastGrid :page="page" type="note" @past-button="setPastButton" />
      </template>
      <template #attendingButtons>
        <AttendingButtons :page="page" :buttons="model.attendingButtons" @open="(id) => $emit('openAttending', id)" />
      </template>
      <template #attendingMeetGrid>
        <AttendingMeetGrid :page="page" @meets="(meets) => $emit('meets', meets)" />
      </template>
    </DxForm>

    <!-- buttons the form's group captions carry -->
    <Teleport v-for="section in sections" :key="section.key" :to="section.host">
      <DxCheckBox
        v-if="section.addFamily"
        class="add-family-checkboxes"
        :value="addToFamily"
        hint="Uncheck to disable this section, check to enable this section"
        @value-changed="(e: any) => toggleAddFamily(section, e.value)"
      />
      <DxButton
        v-else
        :icon="section.open ? 'collapse' : 'expand'"
        hint="click to hide/show this section"
        @click="toggleSection(section)"
      />
    </Teleport>
    <!-- redrawing the form disposes the widgets in its captions, so a new caption gets a new button -->
    <Teleport v-if="contactsCaption" :key="contactsKey" :to="contactsCaption">
      <span class="extra-contacts float-end attendee-form-submits" :class="{ 'dx-state-disabled': !page.state.editing }">
        <DxButton
          :disabled="!page.state.editing"
          text="Add more contacts"
          icon="email"
          styling-mode="outlined"
          type="success"
          height="1.4rem"
          hint="add more different contacts such as more phones/emails"
          @click="$emit('addContact')"
        />
      </span>
    </Teleport>
  </form>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref, shallowRef, watch } from 'vue';
import { DxButton } from 'devextreme-vue/button';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxFileUploader } from 'devextreme-vue/file-uploader';
import { DxForm } from 'devextreme-vue/form';
import { csrfToken } from '../../shared/http';
import { trimContacts } from '../logic/contacts';
import { applySchedulerChange } from '../logic/infos';
import type { PlaceButton } from '../logic/places';
import { completeSubmission, savedUrl } from '../logic/submit';
import { basicInfoItems, formItems, pastButtonName, type FormHost } from '../formItems';
import type { FormModel } from '../formModel';
import { toast, type Page } from '../page';
import AttendingButtons from './AttendingButtons.vue';
import AttendingMeetGrid from './AttendingMeetGrid.vue';
import DuplicatesGrid from './DuplicatesGrid.vue';
import FamilyButtons, { type FamilyButton } from './FamilyButtons.vue';
import FolkAttendeeGrid from './FolkAttendeeGrid.vue';
import PastGrid from './PastGrid.vue';
import PhoneField from './PhoneField.vue';
import PhotoField from './PhotoField.vue';
import PlacesList from './PlacesList.vue';

const props = defineProps<{
  page: Page;
  /** The object the form edits (the record, or for a new person an empty one). */
  formData: Record<string, any>;
  model: FormModel;
  /** New person: what the URL asked for. */
  familyId: string | null;
  join: { meetId: string | null; meetName: string | null; gathering: string | null };
}>();

const emit = defineEmits<{
  openPlace: [button: PlaceButton];
  openFamily: [family: FamilyButton | null];
  openAttending: [attendingId: string | null];
  addContact: [];
  meets: [meets: any[]];
  /** The form has been (re)drawn: widgets outside its slots are back to their initial options. */
  drawn: [];
}>();

const page = props.page;
const form = ref<any>(null);
const formElement = ref<HTMLFormElement | null>(null);
const token = csrfToken();
const instance = () => form.value?.instance;

const photo = reactive<{ preview: string | null }>({ preview: null });
const typedPhones: Record<string, string> = {};
const addToFamily = ref(!!props.familyId);

const onPhotoChosen = (e: { value?: File[] }) => {
  if (e.value?.length) photo.preview = URL.createObjectURL(e.value[0]);
};

const typedNames = () => [
  ...['first_name', 'last_name', 'first_name2', 'last_name2'].map((name) => instance()?.getEditor(name)?.option('value')),
  typedPhones['attendee-mainform-phone1'],
  typedPhones['attendee-mainform-phone2'],
];

/* ---- saving ---- */

const submit = (event: any, confirmMessage: string, extraHeaders: Record<string, unknown>) => {
  const validation = instance().validate();
  if (!validation.isValid) {
    toast((validation.brokenRules || []).map((rule: any) => rule.message).join('. '), 'error', 2000);
    return;
  }
  if (!window.confirm(confirmMessage)) return;

  page.state.loading = true;
  event.component.option('disabled', true);
  if (extraHeaders['X-End-All-Attendee-Activities']) {
    const deathday = instance().getEditor('deathday');
    if (!deathday.option('value')) deathday.option('value', new Date().toISOString());
  }
  const body = new FormData(formElement.value!);
  if (!formElement.value!.querySelector<HTMLInputElement>('input[name="photo"]')?.value) body.delete('photo');

  const headers = completeSubmission(body, { ...extraHeaders }, {
    isNew: page.isNew,
    addToFamily: page.isNew && addToFamily.value,
    joinMeetId: props.join.meetId,
    joinCharacter: instance().getEditor('character')?.option('value'),
    joinGathering: props.join.gathering,
  });

  const infos = page.record.infos;
  if (page.isNew) Object.assign(infos, instance().option('formData').infos);
  infos.contacts = trimContacts(infos.contacts); // removes emptied contacts
  body.set('infos', JSON.stringify(infos));

  page
    .api(page.attendeeUrl, { method: page.isNew ? 'POST' : 'PUT', form: body, headers })
    .then(
      (response) => {
        // reloading picks up the new photo and whatever else the server changed
        window.location.href = savedUrl(window.location.href, response.id);
      },
      (error) => {
        console.log('Failed to save data for main AttendeeForm, error: ', error);
        console.log('formData: ', [...body]);
        toast('saving attendee error', 'error', 5000);
      },
    )
    .finally(() => {
      page.state.loading = false;
      event.component.option('disabled', false);
    });
};

const remove = () => {
  if (
    !window.confirm(
      'Sure to delete ALL data of the attendee? Everything of the attendee will be removed.  Instead, setting finish/death date is usually enough!',
    )
  ) {
    return;
  }
  window.scrollTo(0, 0);
  page.state.loading = true;
  page.api(page.attendeeUrl, { method: 'DELETE' }).then(
    () => {
      page.state.loading = false;
      toast('delete attendee success', 'info', 2500);
      window.location.href = window.location.origin;
    },
    (error) => {
      console.log('Failed to delete data for main AttendeeForm, error: ', error);
      toast('saving attendee error', 'error', 5000);
    },
  );
};

const host: FormHost = {
  page,
  form: instance,
  submit,
  remove,
  addToFamily: () => addToFamily.value,
  join: props.join,
};
const items = formItems(host);

/* ---- the buttons of the form follow the editing switch ---- */

const setButton = (name: string, option: string, value: unknown) => instance()?.getButton(name)?.option(option, value);

const applyButtonStates = () => {
  const editing = page.state.editing;
  const { switched } = page.state;
  setButton('save', 'disabled', !editing);
  setButton('dead', 'disabled', !editing);
  // a deleted record cannot be deleted again, until the switch is used
  setButton('delete', 'disabled', switched ? !editing : !editing || !!page.record.is_removed);
  for (const categoryId of page.pastCategories) {
    setButton(pastButtonName(categoryId), 'disabled', !editing);
    setButton(pastButtonName(categoryId), 'visible', !props.model.grantedPasts.includes(categoryId));
  }
};
watch(() => [page.state.editing, page.state.switched], applyButtonStates);

const setPastButton = (categoryId: number, visible: boolean) => {
  const granted = props.model.grantedPasts.filter((id) => id !== categoryId);
  props.model.grantedPasts.splice(0, props.model.grantedPasts.length, ...(visible ? granted : [...granted, categoryId]));
  setButton(pastButtonName(categoryId), 'visible', visible);
};

/* ---- scheduler / emergency contact flags live on the record ---- */

const changeSchedulers = (attendeeId: string, change: any, deleting: boolean) => {
  if (!applySchedulerChange(page.record, attendeeId, change, deleting)) return;
  page.api(page.attendeeUrl, { method: 'PATCH', json: { infos: page.record.infos } }).catch((error) => {
    console.log('Failed to save scheduler or emergency contacts, error: ', error);
    toast('saving scheduler or emergency contacts error, please try again', 'error', 5000);
  });
};

/* ---- group captions ---- */

interface Section {
  key: number;
  host: HTMLElement;
  content: HTMLElement;
  addFamily: boolean;
  open: boolean;
}

const sections = ref<Section[]>([]);
const contactsCaption = shallowRef<HTMLElement | null>(null);
const contactsKey = ref(0);
let sectionKeys = 0;

const showContent = (section: Section, show: boolean) => {
  section.content.style.display = show ? '' : 'none';
};

const toggleSection = (section: Section) => {
  section.open = !section.open;
  showContent(section, section.open);
};

const toggleAddFamily = (section: Section, checked: boolean) => {
  addToFamily.value = checked;
  showContent(section, checked);
};

/** Puts a hide/show button (or the "add to family" checkbox) in each group caption that lacks one. */
const decorate = () => {
  const root: HTMLElement | undefined = instance()?.element();
  if (!root) return;
  const captions = Array.from(root.querySelectorAll<HTMLElement>('.dx-form-group-caption'));
  const known = sections.value.filter((section) => section.host.isConnected);

  for (const caption of captions) {
    if (known.some((section) => section.host.parentElement === caption)) continue;
    const addFamily = !!caption.closest('.h6.not-shrinkable.leading-checkbox');
    if (!addFamily && caption.closest('.h6.not-shrinkable')) continue;
    const content = caption.parentElement!.querySelector<HTMLElement>(':scope > .dx-form-group-content')!;
    const hostElement = document.createElement('div');
    hostElement.style.display = 'inline-block';
    hostElement.style.marginRight = '1rem';
    caption.prepend(hostElement);
    const section = { key: ++sectionKeys, host: hostElement, content, addFamily, open: true };
    known.push(section);
    if (addFamily && !addToFamily.value) showContent(section, false);
  }
  sections.value = known;
  // "Basic info" is the second caption; only an existing record can get more contacts
  const caption = page.isNew ? null : captions[1] || null;
  if (caption !== contactsCaption.value) contactsKey.value += 1;
  contactsCaption.value = caption;
};

let familyPreselected = false;
const onContentReady = () => {
  page.state.loading = false;
  // the instance is not on the ref yet while the form is first being drawn
  nextTick(() => {
    decorate();
    applyButtonStates();
    emit('drawn');
    if (page.isNew && !familyPreselected) {
      familyPreselected = true;
      instance()?.getEditor('folk_id')?.option('value', props.familyId);
    }
  });
};

const onFieldDataChanged = (e: any) => {
  e.component.validate();
  if (page.isNew) page.grids.duplicates?.refresh();
};

defineExpose({
  instance,
  /** After a contact method is added: redraw the basic info block with its field. */
  showContacts: (contacts: Record<string, unknown>) => {
    instance().itemOption('basic-info-container', 'items', basicInfoItems(host, contacts));
    nextTick(decorate);
  },
});
</script>
