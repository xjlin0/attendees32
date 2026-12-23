<!-- One address of the person or of a family: view, change, add or delete it. -->
<template>
  <form id="place-update-popup-form" @submit.prevent>
    <div class="popup-place-update">
      <DxPopup
        v-if="current"
        :key="current.session"
        :visible="current.visible"
        :title="current.title"
        :wrapper-attr="wrapperAttr"
        :drag-enabled="true"
        :show-close-button="true"
        @hiding="closeLookups"
        @hidden="onHidden"
        @update:visible="setVisible"
      >
        <DxForm
          ref="form"
          class="locate-form"
          :read-only="!page.state.editing"
          :form-data="current.data"
          :col-count="12"
          :scrolling-enabled="true"
          :show-colon-after-label="false"
          required-mark="*"
          label-location="top"
          min-col-width="20%"
          :show-validation-summary="true"
          :items="current.items"
        >
          <template #addressLinks>
            <div>
              <!-- `current` is gone once the popup has closed, while this block may still be drawn -->
              <div v-if="current?.button.addressRaw">
                <span>Show Map Link: </span><a target="_blank" :href="mapLink(current.button.addressRaw)">{{ current.button.addressRaw }}</a><a
                  v-if="current.button.value && page.canSeeAllAttendees"
                  id="find-neighbors-btn"
                  href="#"
                  data-testid="find-neighbors-btn"
                  class="ml-3"
                  style="margin-left: 15px"
                  @click.prevent="findNeighbors"
                >🔎Find neighbors</a>
              </div>
            </div>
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
import { applyTypedAddress, mapLink, type PlaceButton } from '../logic/places';
import { toast, type Page } from '../page';
import { addressStore, stateStore } from '../stores/lookups';
import { usePopupSession } from './usePopupSession';

const props = defineProps<{ page: Page }>();
const emit = defineEmits<{
  saved: [button: PlaceButton, place: any];
  deleted: [button: PlaceButton];
  findNeighbors: [placeId: string, addressRaw: string];
}>();

const page = props.page;
const form = ref<any>(null);
const wrapperAttr = { 'data-testid': 'place-popup' };
const CALIFORNIA = 6;

// One object for the address of every new place: it starts where the last one was left.
const defaults = { address: { type: 'street' }, display_order: 0, display_name: 'main' };
/** The place last read, which the address lookup always offers. */
let fetched: any = {};

const { current, patch, start, isCurrent, hide, setVisible, onHidden } = usePopupSession<{
  visible: boolean;
  title: string;
  button: PlaceButton;
  data: any;
  items: any[];
}>();

const instance = () => form.value?.instance;
const editor = (name: string) => instance().getEditor(name);

const closeLookups = () => {
  instance()?.getEditor('address.id')?.close();
  instance()?.getEditor('address.state_id')?.close();
};

const findNeighbors = () => {
  const { value, addressRaw } = current.value!.button;
  hide();
  emit('findNeighbors', value!, addressRaw!);
};

const url = (button: PlaceButton) => page.dataset.placePopupAction + (button.value ? button.value + '/' : '');

const showNewAddressFields = () => {
  instance().itemOption('NewAddressItems', 'visible', true);
  editor('address.id')?.option('visible', false);
};
const hideButtons = (...names: string[]) =>
  names.forEach((name) => instance().getButton(name)?.option('visible', false));

const buildItems = (button: PlaceButton) => {
  const save = (e: any) => {
    if (!e.validationGroup.validate().isValid || !window.confirm('Are you sure to submit the popup Place Form?')) return;
    const userData = instance().option('formData');

    if (instance().itemOption('NewAddressItems').visible) {
      const typed = (field: string) => editor(field).option('value');
      const state = editor('address.state_id').option('selectedItem');
      if (!state) return;
      applyTypedAddress(
        userData,
        {
          extra: typed('address.extra'),
          streetNumber: typed('address.street_number'),
          route: typed('address.route'),
          city: typed('address.city'),
          zip: typed('address.postal_code'),
          state,
        },
        button.objectName,
      );
    }

    page.api(url(button), { method: userData.id ? 'PUT' : 'POST', json: userData }).then(
      (saved) => {
        hide();
        toast('saving place success', 'success', 2500);
        emit('saved', button, saved);
      },
      (error) => {
        console.log('Failed to save data for place Form in Popup, error: ', error);
        console.log('formData: ', userData);
        toast('saving locate error', 'error', 5000);
      },
    );
  };

  const editAddress = () => {
    if (!window.confirm(`Are you sure to edit the ${button.objectName}'s address?`)) return;
    showNewAddressFields();
    hideButtons('editAddressButton', 'newAddressButton');
  };

  const newAddress = () => {
    if (!window.confirm('Are you sure to add new address?')) return;
    showNewAddressFields();
    hideButtons('newAddressButton', 'editAddressButton');
    patch({ title: 'Creating Address' });
    const address = instance().option('formData').address;
    if (address) address.id = null;
    editor('address.state_id').option('value', CALIFORNIA);
  };

  const remove = () => {
    if (
      !window.confirm(
        'Are you sure to delete the place? Instead, setting "move out" date or "Add new address" is usually enough!',
      )
    ) {
      return;
    }
    page.api(url(button), { method: 'DELETE' }).then(
      () => {
        hide();
        toast('Place deleted successfully', 'info', 2500);
        emit('deleted', button);
      },
      (error) => {
        console.log('Failed to delete Place in Popup, error: ', error);
        toast('delete place error', 'error', 5000);
      },
    );
  };

  const stringLength = (max: number, message: string) => ({ type: 'stringLength', max, message });
  const date = (dataField: string, label: string, helpText: string) => ({
    colSpan: 3,
    dataField,
    editorType: 'dxDateBox' as const,
    label: { text: label },
    helpText,
    editorOptions: {
      type: 'date',
      showClearButton: true,
      dateSerializationFormat: 'yyyy-MM-dd',
      placeholder: 'click calendar',
    },
  });
  const part = (dataField: string, helpText: string, label: string | null, placeholder: string, rule: unknown) => ({
    colSpan: 4,
    dataField,
    helpText,
    ...(label ? { label: { text: label } } : {}),
    editorOptions: { placeholder },
    validationRules: [rule],
  });
  const action = (name: string, buttonOptions: Record<string, unknown>, visible = true) => ({
    colSpan: 3,
    itemType: 'button' as const,
    name,
    horizontalAlignment: 'left' as const,
    visible,
    buttonOptions: {
      elementAttr: { class: 'attendee-form-submits' },
      disabled: !page.state.editing,
      useSubmitBehavior: false,
      ...buttonOptions,
    },
  });

  return [
    {
      colSpan: 3,
      dataField: 'display_name',
      helpText: 'Why attendee occupy here',
      isRequired: true,
      editorOptions: { placeholder: 'Main/parent/past, etc' },
      validationRules: [stringLength(50, "display name can't be more than 50 characters")],
    },
    {
      colSpan: 3,
      dataField: 'display_order',
      helpText: '0 is shown before 1,2...',
      isRequired: true,
      editorOptions: { placeholder: '0/1/2/3, etc' },
      validationRules: [
        { type: 'range', max: 32767, min: 0, message: 'display_order should be between 0 and 32767' },
        { type: 'required', message: 'display_order is required' },
      ],
    },
    date('start', 'stay from', 'When moved in?'),
    date('finish', 'stay until', 'When moved out?'),
    {
      dataField: 'address',
      label: { location: 'left' as const, text: ' ', showColon: false },
      colSpan: 12,
      template: 'addressLinks',
    },
    {
      colSpan: 12,
      dataField: 'address.id',
      name: 'existingAddressSelector',
      label: { text: 'Address' },
      editorType: 'dxLookup' as const,
      editorOptions: {
        showClearButton: true,
        elementAttr: { class: 'address-lookup-search' },
        valueExpr: 'id',
        displayExpr: 'formatted',
        placeholder: 'Select a value...',
        searchExpr: ['street_number', 'formatted'],
        searchPlaceholder: 'Search addresses by family name or address',
        minSearchLength: 3,
        searchTimeout: 200,
        dropDownOptions: { showTitle: false, hideOnOutsideClick: true },
        dataSource: addressStore(page, () => fetched),
        onValueChanged: (e: any) => {
          if (e.previousValue === e.value) return;
          const selected = e.component
            .getDataSource()
            ?.items()
            .find((address: any) => address?.id === e.value);
          if (selected) instance().updateData('address', selected);
        },
      },
    },
    {
      itemType: 'group' as const,
      visible: false,
      name: 'NewAddressItems',
      colSpan: 12,
      colCount: 12,
      items: [
        part('address.street_number', 'no road name please', 'Door number', "example: '22416'", stringLength(20, "Door number can't be more than 20 characters")),
        part('address.route', 'no door number please', 'Road', "example: 'A street'", stringLength(100, "route can't be more than 100 characters")),
        part('address.extra', 'suite/floor number, etc', 'Extra: unit/apt', 'example: Apt 2G', stringLength(20, "extra can't be more than 20 characters")),
        { ...part('address.city', 'Village/Town name', 'City', "example: 'San Francisco'", stringLength(165, "City can't be more than 165 characters")), name: 'locality' },
        part('address.postal_code', 'ZIP code', null, "example: '94106'", stringLength(10, "postal code can't be more than 10 characters")),
        {
          colSpan: 4,
          dataField: 'address.state_id',
          label: { text: 'State' },
          editorType: 'dxLookup' as const,
          editorOptions: {
            elementAttr: { class: 'state-lookup-search' },
            valueExpr: 'id',
            displayExpr: (item: any) => (item ? `${item.name}, ${item.country_name}` : null),
            placeholder: "Example: 'CA'",
            searchExpr: ['name'],
            searchPlaceholder: 'Search states',
            minSearchLength: 2,
            searchTimeout: 200,
            dropDownOptions: { showTitle: false, hideOnOutsideClick: true },
            dataSource: stateStore(page),
          },
        },
      ],
    },
    action('savePlace', {
      text: 'Save Place',
      icon: 'save',
      hint: 'save Place data in the popup',
      type: 'default',
      useSubmitBehavior: true,
      onClick: save,
    }),
    action(
      'editAddressButton',
      { text: 'Edit the address', icon: 'edit', hint: 'Modifying the current address, without creating one', type: 'success', onClick: editAddress },
      !!button.value,
    ),
    action('newAddressButton', {
      text: 'Add new address',
      icon: 'home',
      hint: "Can't find exiting address, add a new address here",
      type: 'normal',
      onClick: newAddress,
    }),
    action('deletePlaceButton', {
      text: 'Delete Place',
      icon: 'trash',
      hint: 'delete the current place in the popup',
      type: 'danger',
      onClick: remove,
    }),
  ];
};

const show = (place: any) => {
  fetched = place;
  instance().option('formData', place);
};

const open = async (button: PlaceButton) => {
  const session = await start({
    visible: true,
    title: (button.value ? 'Viewing ' : 'Creating ') + button.desc,
    button,
    data: { ...defaults, content_type: parseInt(String(button.contentType), 10), object_id: button.objectId },
    items: buildItems(button),
  });
  if (!button.value) return;

  // coordinates are looked up the first time someone looks at an address without them
  if (button.needsGeocoding) {
    page.api(`${page.dataset.geocodingEndpoint}${button.value}/`, { method: 'POST' }).then(
      (response) => {
        if (response?.success) button.needsGeocoding = false;
      },
      (error) => console.log('Failed to geocode the place, error: ', error),
    );
  }

  const record = page.record;
  const known = (record.places || [])
    .concat((record.folkattendee_set || []).flatMap((fa: any) => fa.folk.places))
    .find((place: any) => place.id === button.value);
  if (!page.state.editing && known) return show(known);
  page.api(`${page.dataset.placePopupAction}${button.value}/`).then(
    (response) => {
      if (!isCurrent(session)) return;
      show(response);
      instance().option('onFieldDataChanged', (e: any) => e.component.validate());
    },
    (error) => console.log('Failed to fetch data for Locate Form in Popup, error: ', error),
  );
};

defineExpose({ open });
</script>
