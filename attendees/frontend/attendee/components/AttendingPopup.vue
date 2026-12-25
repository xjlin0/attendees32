<!-- One registration in a group: view, create, or delete it. -->
<template>
  <form id="attending-update-popup-form" @submit.prevent>
    <div class="popup-attending-update">
      <DxPopup
        v-if="current"
        :key="current.session"
        :visible="current.visible"
        :title="current.title"
        :drag-enabled="true"
        :show-close-button="true"
        @hiding="closeLookup"
        @hidden="onHidden"
        @update:visible="setVisible"
      >
        <DxForm
          ref="form"
          class="attendingForm"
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
        />
      </DxPopup>
    </div>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxForm } from 'devextreme-vue/form';
import { DxPopup } from 'devextreme-vue/popup';
import { registrationIsFree } from '../logic/attendings';
import { toast, type Page } from '../page';
import { assemblyRawStore, registrantStore } from '../stores/lookups';
import { usePopupSession } from './usePopupSession';

const props = defineProps<{ page: Page }>();
const emit = defineEmits<{ saved: [attending: any]; deleted: [attendingId: string] }>();

const page = props.page;
const form = ref<any>(null);
const { current, start, isCurrent, hide, setVisible, onHidden } = usePopupSession<{
  visible: boolean;
  title: string;
  data: any;
  items: any[];
}>();

// One object for every "new" popup: it starts where the last one was left.
const newAttending: Record<string, any> = { category: 'primary' };
/** The attending last read from the server; its registrant is always offered by the lookup. */
let fetched: any = {};

const instance = () => form.value?.instance;

/** A registrant can register once per group. */
const validateRegistration = (): Promise<unknown> => {
  const registration = instance().option('formData')?.registration || {};
  if (!page.state.editing) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    page
      .api(page.dataset.attendingsEndpoint, {
        data: {
          registration__assembly: registration.assembly,
          registration__registrant: registration.registrant,
        },
      })
      .then((response) => {
        if (registrationIsFree(response?.data || [], registration)) resolve();
        else reject();
      })
      .catch((error) => console.log('Failed to check registration, error: ', error));
  });
};

const closeLookup = () => instance()?.getEditor('registration.registrant')?.close();

const buildItems = (attendingId: string | null) => {
  const url = page.dataset.attendingPopupAction + (attendingId ? attendingId + '/' : '');
  const once = 'Same Group/Registrant can only register once';
  const unique = (other: string) => ({
    type: 'async',
    message: `Same Group/Registrant exists, please select other ${other} or close the popup to find that registration`,
    validationCallback: validateRegistration,
  });

  const save = (e: any) => {
    const result = e.validationGroup.validate();
    if (result.status !== 'pending') return;
    result.complete.then((validation: any) => {
      if (validation.status !== 'valid' || !window.confirm('are you sure to submit the popup attendingForm?')) return;
      const userData = instance().option('formData');
      page.api(url, { method: userData.id ? 'PUT' : 'POST', json: userData }).then(
        (response) => {
          hide();
          toast('saving attending success', 'success', 2500);
          emit('saved', response);
        },
        (error) => {
          console.log('Failed to save data for AttendingForm in Popup, error: ', error);
          console.log('formData: ', userData);
          toast('saving attending error', 'error', 5000);
        },
      );
    });
  };

  const remove = () => {
    if (
      !window.confirm(
        'Are you sure to delete the attending and all its registrations&activities? Instead, setting "finish" dates in all its activities in the table is usually enough!',
      )
    ) {
      return;
    }
    page.api(url, { method: 'DELETE' }).then(
      () => {
        hide();
        toast('attending deleted successfully', 'info', 2500);
        emit('deleted', String(attendingId));
      },
      (error) => {
        console.log('Failed to delete attending in Popup, error: ', error);
        toast('delete attending error!', 'error', 5000);
      },
    );
  };

  const button = (name: string, buttonOptions: Record<string, unknown>) => ({
    itemType: 'button' as const,
    name,
    horizontalAlignment: 'left' as const,
    buttonOptions: {
      elementAttr: { class: 'attendee-form-submits' },
      disabled: !page.state.editing,
      useSubmitBehavior: false,
      ...buttonOptions,
    },
  });

  return [
    {
      dataField: 'registration.assembly',
      editorType: 'dxSelectBox' as const,
      validationRules: [unique('assembly')],
      helpText: once,
      label: { text: 'Belonging Group (Assembly)', showColon: true },
      editorOptions: {
        valueExpr: 'id',
        displayExpr: 'division_assembly_name',
        placeholder: 'Select a value...',
        showClearButton: true,
        dataSource: { store: assemblyRawStore(page) },
      },
    },
    {
      dataField: 'registration.registrant',
      validationRules: [unique('registrant')],
      helpText: once,
      label: { text: 'Registrant' },
      editorType: 'dxLookup' as const,
      editorOptions: {
        showClearButton: true,
        elementAttr: { class: 'attendee-lookup-search' },
        valueExpr: 'id',
        displayExpr: 'infos.names.original',
        placeholder: 'Select a value...',
        searchPlaceholder: 'Search attendee',
        minSearchLength: 3,
        searchTimeout: 200,
        dropDownOptions: { showTitle: false, hideOnOutsideClick: true },
        dataSource: registrantStore(page, () => fetched.registration?.registrant),
      },
    },
    {
      dataField: 'category',
      helpText: 'help text can be changed in /static/js /persons /datagrid_attendee_update_view.js',
      isRequired: true,
    },
    button('saveAttending', {
      text: 'Save Attending',
      icon: 'save',
      hint: 'save attending data in the popup',
      type: 'default',
      onClick: save,
    }),
    button('deleteAttendingButton', {
      text: 'Delete Attending',
      icon: 'trash',
      hint: 'delete the current Attending in the popup',
      type: 'danger',
      onClick: remove,
    }),
  ];
};

const open = async (attendingId: string | null) => {
  const session = await start({
    visible: true,
    title: attendingId ? 'Viewing attending' : 'Creating attending',
    data: newAttending,
    items: buildItems(attendingId),
  });
  if (!attendingId) return;
  page.api(`${page.dataset.attendingPopupAction}${attendingId}/`).then(
    (response) => {
      fetched = response;
      if (isCurrent(session)) instance().option('formData', response);
    },
    (error) => console.log('Failed to fetch data for AttendingForm in Popup, error: ', error),
  );
};

defineExpose({ open });
</script>
