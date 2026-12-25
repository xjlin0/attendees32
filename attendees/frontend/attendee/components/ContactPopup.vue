<!-- "Add Contact": one more contact method. What was typed stays until a save succeeds. -->
<template>
  <form id="popup-more-contacts-form" @submit.prevent>
    <div class="popup-more-contacts">
      <DxPopup
        v-if="opened"
        v-model:visible="visible"
        title="Add Contact"
        max-width="50%"
        max-height="50%"
        :show-close-button="true"
        :drag-enabled="true"
      >
        <DxForm
          ref="form"
          class="contact-form"
          :scrolling-enabled="true"
          :show-colon-after-label="false"
          required-mark="*"
          :show-validation-summary="true"
          :items="items"
        />
      </DxPopup>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxForm } from 'devextreme-vue/form';
import { DxPopup } from 'devextreme-vue/popup';
import { trimContacts } from '../logic/contacts';
import { toast, type Page } from '../page';

const props = defineProps<{ page: Page }>();
const emit = defineEmits<{ saved: [contacts: Record<string, string>] }>();

const page = props.page;
const form = ref<any>(null);
const opened = ref(false);
const visible = ref(false);

const save = () => {
  const instance = form.value.instance;
  if (!instance.validate().isValid) return;
  const infos = page.record.infos;
  const added = trimContacts(instance.option('formData'));
  infos.contacts = trimContacts(infos.contacts); // removes emptied contacts
  infos.contacts[added.contactKey] = added.contactValue;

  page.api(page.attendeeUrl, { method: 'PATCH', json: { infos } }).then(
    (response) => {
      instance.resetValues();
      emit('saved', response.infos.contacts);
      visible.value = false;
      toast('saving custom contact success', 'success', 2500);
    },
    (error) => {
      console.log('Failed to save data for custom contact in Popup, response and infos data: ', error, infos);
      visible.value = false;
      toast('saving custom contact error', 'error', 5000);
    },
  );
};

const items = [
  {
    dataField: 'contactKey',
    editorOptions: { placeholder: 'for example: WeChat1' },
    helpText: 'Any contact such as email3/phone3/fax1, etc',
    label: { text: 'Contact method' },
    isRequired: true,
    validationRules: [
      { type: 'required', message: 'Contact method is required' },
      { type: 'stringLength', min: 2, message: "Contact method can't be less than 2 characters" },
      {
        type: 'custom',
        message: 'That contact method exists already',
        validationCallback: (e: any) => !Object.keys(page.record.infos.contacts).includes(e.value.trim()),
      },
    ],
  },
  {
    dataField: 'contactValue',
    editorOptions: { placeholder: 'for example: JohnSmith1225' },
    helpText: 'Contact such as name@email.com/+15101234567 etc',
    label: { text: 'Contact content' },
    isRequired: true,
    validationRules: [
      { type: 'required', message: 'Contact content is required' },
      { type: 'stringLength', min: 2, message: "Contact content can't be less than 2 characters" },
    ],
  },
  {
    itemType: 'button' as const,
    name: 'saveContact',
    horizontalAlignment: 'left' as const,
    buttonOptions: {
      elementAttr: { class: 'attendee-form-submits' },
      text: 'Save Custom Contact',
      icon: 'save',
      hint: 'save Custom Contact in the popup',
      type: 'default',
      useSubmitBehavior: false,
      onClick: save,
    },
  },
];

defineExpose({
  open: () => {
    opened.value = true;
    visible.value = true;
  },
});
</script>
