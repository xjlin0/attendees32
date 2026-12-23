<!-- A family's own attributes: view, create or delete it. -->
<template>
  <form id="family-attr-update-popup-form" @submit.prevent>
    <div class="popup-family-attr-update">
      <DxPopup
        v-if="current"
        :key="current.session"
        :visible="current.visible"
        :title="current.title"
        :drag-enabled="true"
        :show-close-button="true"
        @hidden="onHidden"
        @update:visible="setVisible"
      >
        <DxForm
          ref="form"
          class="familyAttrForm"
          :read-only="!page.state.editing"
          :form-data="current.data"
          :col-count="3"
          :scrolling-enabled="true"
          :show-colon-after-label="false"
          required-mark="*"
          label-location="top"
          min-col-width="20%"
          :show-validation-summary="true"
          :items="current.items"
        >
          <template #memberCount>
            <div><p class="family-member-count">{{ memberCount }}</p></div>
          </template>
        </DxForm>
      </DxPopup>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxForm } from 'devextreme-vue/form';
import { DxPopup } from 'devextreme-vue/popup';
import type { Family } from '../logic/families';
import { toast, type Page } from '../page';
import { divisionsRawStore } from '../stores/lookups';
import type { FamilyButton } from './FamilyButtons.vue';
import { usePopupSession } from './usePopupSession';

const props = defineProps<{
  page: Page;
  /** The values a new family starts from. One object: it keeps what was typed last. */
  defaults: Record<string, any>;
  families: () => Family[];
}>();
const emit = defineEmits<{
  saved: [family: any, isNew: boolean, button: FamilyButton | null];
  deleted: [button: FamilyButton];
}>();

const page = props.page;
const form = ref<any>(null);
const memberCount = ref(0);
let fetched: any = {};

const { current, start, isCurrent, hide, setVisible, onHidden } = usePopupSession<{
  visible: boolean;
  title: string;
  data: any;
  items: any[];
}>();

const instance = () => form.value?.instance;

const buildItems = (button: FamilyButton | null) => {
  const url = page.dataset.familyPopupAction + (button ? button.id + '/' : '');

  const save = () => {
    if (!instance().validate().isValid || !window.confirm('are you sure to submit the popup Family attr Form?')) return;
    const userData = instance().option('formData');
    userData.categoryId = page.dataset.familyCategoryId;
    const headers: Record<string, string> = userData.infos?.print_directory ? { 'X-Print-Directory': 'true' } : {};
    page.api(url, { method: userData.id ? 'PUT' : 'POST', json: userData, headers }).then(
      (saved) => {
        hide();
        toast('saving Family attr success', 'success', 2500);
        emit('saved', saved, !userData.id, button);
      },
      (error) => {
        console.log('Failed to save data for Family attr Form in Popup, error: ', error);
        console.log('formData: ', userData);
        toast('saving Family error', 'error', 5000);
      },
    );
  };

  const remove = () => {
    if (
      !window.confirm(
        'Are you sure to delete the family and all its places and marital relationships in the popup?  Instead, editing the "finish" date or members is usually enough!',
      )
    ) {
      return;
    }
    page.api(`${page.dataset.familyPopupAction}${fetched.id}/`, { method: 'DELETE' }).then(
      () => {
        hide();
        toast('Family deleted successfully', 'info', 2500);
        emit('deleted', button!);
      },
      (error) => {
        console.log('Failed to delete Family in Popup, error: ', error);
        toast('delete Family error', 'error', 5000);
      },
    );
  };

  const action = (name: string, cssClass: string, buttonOptions: Record<string, unknown>) => ({
    colSpan: 1,
    itemType: 'button' as const,
    name,
    horizontalAlignment: 'left' as const,
    buttonOptions: {
      elementAttr: { class: cssClass },
      disabled: !page.state.editing,
      ...buttonOptions,
    },
  });

  return [
    {
      colSpan: 1,
      dataField: 'display_name',
      label: { text: 'Name' },
      helpText: 'what family is this?',
      isRequired: true,
      editorOptions: { placeholder: 'Main/parent/past, etc' },
    },
    {
      colSpan: 1,
      dataField: 'display_order',
      helpText: '0 is shown before 1,2...',
      isRequired: true,
      editorOptions: { placeholder: '0/1/2/3, etc' },
      validationRules: [
        { type: 'range', max: 32767, min: 0, message: 'display_order should be between 0 and 32767' },
        { type: 'required', message: 'display_order is required' },
      ],
    },
    {
      colSpan: 1,
      dataField: 'division',
      editorType: 'dxSelectBox' as const,
      isRequired: true,
      label: { text: 'Family major Division' },
      editorOptions: {
        valueExpr: 'id',
        displayExpr: 'display_name',
        placeholder: 'Select a value...',
        dataSource: { store: divisionsRawStore(page) },
      },
    },
    {
      colSpan: 1,
      visible: !!page.dataset.userOrganizationDirectoryMeet,
      dataField: 'infos.print_directory',
      label: { text: 'Print in directory?' },
      dataType: 'boolean' as const,
      editorType: 'dxCheckBox' as const,
    },
    action('saveFamily', 'attendee-form-submits', {
      text: 'Save Family',
      icon: 'save',
      hint: 'save Family attr data in the popup',
      type: 'default',
      useSubmitBehavior: true,
      onClick: save,
    }),
    // a family that is not saved yet cannot be deleted; its cell stays empty
    button
      ? action('deleteFamily', 'attendee-form-submits family-delete-button', {
          text: 'Delete Family, Places, Relationships',
          icon: 'trash',
          hint: 'delete the Family with their places & marital relationships.',
          type: 'danger',
          useSubmitBehavior: false,
          onClick: remove,
        })
      : { colSpan: 1, itemType: 'empty' as const },
    {
      colSpan: 1,
      name: 'familyMemberCount',
      helpText: 'Close the popup to see family members in the table',
      label: { text: 'family member count' },
      template: 'memberCount',
    },
  ];
};

const show = (family: any) => {
  memberCount.value = family.attendees.length;
  // with other families around, only the person leaves (the family itself is kept)
  if (family.attendees.length > 1) {
    instance().getButton('deleteFamily')?.option('text', 'Remove attendee from Family');
  }
  fetched = family;
  instance().option('formData', family);
};

const open = async (button: FamilyButton | null) => {
  memberCount.value = 0;
  const session = await start({
    visible: true,
    title: button ? 'Viewing Family of ' + button.name : 'Creating new Family',
    data: props.defaults,
    items: buildItems(button),
  });
  if (!button) return;

  const known = props.families().find((family) => family.id === button.id);
  if (!page.state.editing && known) return show(known);
  page.api(`${page.dataset.familyPopupAction}${button.id}/`).then(
    (response) => {
      if (isCurrent(session)) show(response);
    },
    (error) => console.log('Failed to fetch data for Family Attr Form in Popup, error: ', error),
  );
};

defineExpose({ open });
</script>
