<template>
  <div class="container">
    <h3>
      Activity participation grouped by family -- Printing Configuration
    </h3>

    <h4>
      After clicking "Generate report for print" button, you can click members for pausing participations and print.
    </h4>
    <h4>
      After clicking "Generate envelopes for print" button, you can click members links or print.
    </h4>

    <form
      id="attendingmeet-print-configuration"
      name="attendingmeetPrintConfigurationForm"
      :action="dataset.pdfUrl"
    >
      <DxForm ref="formRef" :items="items" @content-ready="loadOptions" />
    </form>
    <br />
    <!-- Bound, so that Vite leaves Django's static file alone. -->
    <img :src="envelopePicture" width="90%" />
    <div class="spinner-border" :class="{ 'd-none': !submitting }" role="status">
      <span class="sr-only">
        Loading...
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { DxForm } from 'devextreme-vue/form';
import { useBackNavigation } from '../shared/useBackNavigation';
import { useFormItems } from './composables/useFormItems';
import { allTagSlugs, buildPrintQuery } from './printConfiguration';

const props = defineProps<{ dataset: Record<string, string> }>();

const envelopePicture = '/static/images/envelope.png';
const formRef = ref<InstanceType<typeof DxForm>>();
const submitting = ref(false);
const form = (): any => formRef.value?.instance;

const selectAllDivisions = () => {
  const tagBox = form()?.getEditor('divisions');
  tagBox?.option('value', allTagSlugs(tagBox.option('items')));
};

const loadOptions = (e: any) => {
  e.component.getEditor('divisions')?.getDataSource().reload();
  e.component.getEditor('meet')?.getDataSource().reload();
};

const submitForm = (confirmMessage: string, url: string) => {
  if (form().validate().isValid) {
    if (window.confirm(confirmMessage)) {
      const query = buildPrintQuery(form().option('formData'));
      submitting.value = true;
      window.location.href = `${url}?${query}`;
    }
  } else {
    window.alert('Please check the form again. Something missing!');
  }
};

const items = useFormItems({
  meetsEndpointBySlug: props.dataset.meetsEndpointBySlug,
  divisionsEndpoint: props.dataset.divisionsEndpoint,
  userOrganizationFullName: props.dataset.userOrganizationFullName,
  selectAllDivisions,
  onReport: () =>
    submitForm(
      'Do you want to see the participations for print? (This will take 20 secs. After pages show up, please press Ctrl-P or Cmd-P to print)',
      props.dataset.pdfUrl,
    ),
  onEnvelopes: () =>
    submitForm(
      'Do you want to see the envelopes for print? (This will take 10 secs. After pages show up, please press Ctrl-P or Cmd-P to print) ',
      props.dataset.envelopesUrl,
    ),
});

watch(submitting, (disabled) => {
  form()?.getButton('report')?.option('disabled', disabled);
  form()?.getButton('envelopes')?.option('disabled', disabled);
});

useBackNavigation(() => {
  submitting.value = false;
});
</script>
