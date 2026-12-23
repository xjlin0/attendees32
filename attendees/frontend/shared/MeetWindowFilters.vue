<!--
  The filter row of the Gatherings and Attendances pages: the From / Till window, the meets it
  offers (grouped by assembly), and the schedule and duration of a single chosen meet. Extra
  filters go in the default slot. The window and the chosen meets are kept in sessionStorage.
-->
<script setup lang="ts">
import { ref, watch } from 'vue';
import { DxDateBox } from 'devextreme-vue/date-box';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { DxTextBox } from 'devextreme-vue/text-box';
import { DxValidator } from 'devextreme-vue/validator';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import ValidationEngine from 'devextreme/ui/validation_engine';
import { request } from './http';
import { accessItemFromSessionStorage } from './utilities';
import {
  defaultFrom,
  defaultTill,
  describeSchedule,
  groupedSlugs,
  isWindowValid,
  toQueryDate,
  toStoreError,
  type Meet,
} from './occasionLogic';

const props = defineProps<{
  /** sessionStorage key of this page's filter choices. */
  storageKey: string;
  validationGroup: string;
  meetsEndpoint: string;
  /** Which records the meets are for. */
  model: 'gathering' | 'attendance';
  /** Offer only the meets active within the window. */
  filterByDate: boolean;
  tillLabel: string;
  fromHelp: string;
  tillHelp: string;
  meetsHelp: string;
  durationDisabled?: boolean;
}>();

const emit = defineEmits<{
  'from-changed': [];
  'till-changed': [];
  'meets-changed': [meets: string[]];
}>();

const stored = (key: string) => accessItemFromSessionStorage(props.storageKey, key);
const store = (key: string, value: unknown) => accessItemFromSessionStorage(props.storageKey, key, value);
const storedDate = (key: string, fallback: Date): Date => (stored(key) ? new Date(stored(key)) : fallback);

const from = ref<Date | null>(storedDate('filterFromString', defaultFrom()));
const till = ref<Date | null>(storedDate('filterTillString', defaultTill()));
const duration = ref<any>(90);
const durationHelp = ref('(minutes)');
const durationVisible = ref(true);
const meetsHelpText = ref(props.meetsHelp);
/** Number of schedule rules of the single chosen meet; 0 when it has none or several meets are chosen. */
const ruleCount = ref(0);

let meets: string[] = [];
let meetsBox: any = null;
const meetsBySlug = new Map<string, Meet>();

const validate = (): boolean => ValidationEngine.validateGroup(props.validationGroup).isValid ?? false;

const meetsDataSource = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const params: Record<string, any> = { take: 999, model: props.model, grouping: 'assembly_name' };
      if (props.filterByDate) {
        params.start = toQueryDate(from.value);
        params.finish = toQueryDate(till.value);
      }
      let result: any;
      try {
        result = await request(props.meetsEndpoint, { data: params });
      } catch (error) {
        throw toStoreError(error);
      }
      (result.data || []).forEach((group: any) =>
        group.items.forEach((meet: Meet) => meetsBySlug.set(meet.slug, meet)),
      );
      // Select the remembered meets again, once the box has the new list.
      setTimeout(() => meetsBox?.option('value', stored('selectedMeetSlugs') || []));
      return result.data;
    },
  }),
  key: 'slug',
});

const reloadMeets = () => meetsDataSource.reload();
// Not the checkbox's own handler: the prop only changes after that has run.
watch(() => props.filterByDate, reloadMeets);
const selectAllMeets = () => meetsBox.option('value', groupedSlugs(meetsBox.option('items')));

const onFromChanged = (e: any) => {
  from.value = e.value;
  store('filterFromString', e.value ? e.value.toJSON() : null); // null gets all rows
  emit('from-changed');
  if (props.filterByDate) reloadMeets();
};

const onTillChanged = (e: any) => {
  till.value = e.value;
  store('filterTillString', e.value ? e.value.toJSON() : null);
  emit('till-changed');
  if (props.filterByDate) reloadMeets();
};

const onMeetsChanged = (e: any) => {
  meets = e.value || [];
  store('selectedMeetSlugs', e.value);
  validate();
  ruleCount.value = 0;
  meetsHelpText.value = props.meetsHelp;
  const meet = meets.length === 1 ? meetsBySlug.get(meets[0]) : undefined;
  if (meet) {
    const schedule = describeSchedule(meet, navigator.language);
    ruleCount.value = schedule.ruleCount;
    duration.value = schedule.duration;
    durationVisible.value = schedule.ruleCount < 2;
    durationHelp.value = schedule.ruleCount > 1 ? 'Disabled for multiple events' : 'minutes';
    meetsHelpText.value = schedule.text;
  }
  emit('meets-changed', meets);
};

const fromRules = [
  {
    type: 'custom',
    reevaluate: true,
    message: 'filter date "Till" is earlier than "From"',
    validationCallback: (e: any) => isWindowValid(e.value, till.value),
  },
];
const tillRules = [
  {
    type: 'custom',
    reevaluate: true,
    message: 'filter date "Till" is earlier than "From"',
    validationCallback: (e: any) => isWindowValid(from.value, e.value),
  },
];
const requiredRules = [{ type: 'required' }];

const meetsButtons = [
  'clear',
  {
    name: 'selectAll',
    stylingMode: 'outlined',
    location: 'after',
    options: {
      icon: 'fas fa-solid fa-check-double',
      type: 'default',
      elementAttr: { title: 'select all meets' },
      onClick: selectAllMeets,
    },
  },
];
const onMeetsBoxInitialized = (e: any) => (meetsBox = e.component);

defineExpose({
  from: () => from.value,
  till: () => till.value,
  meets: () => meets,
  duration: () => duration.value,
  ruleCount: () => ruleCount.value,
  meetBySlug: (slug: string) => meetsBySlug.get(slug),
  meetById: (id: number) => [...meetsBySlug.values()].find((meet) => meet.id === id),
  validate,
  selectAllMeets,
  clearMeets: () => meetsBox.option('value', []),
  resetWindow: () => {
    from.value = defaultFrom();
    till.value = defaultTill();
  },
});
</script>

<template>
  <form class="filters-dxform meet-window-filters" @submit.prevent>
    <div class="row">
      <div class="col-3 filter-from">
        <label class="dx-field-item-label-text">From (mm/dd/yyyy):</label>
        <DxDateBox
          v-model:value="from"
          type="datetime"
          :show-clear-button="true"
          :on-value-changed="onFromChanged"
        >
          <DxValidator :validation-group="validationGroup" :validation-rules="fromRules" />
        </DxDateBox>
        <div class="dx-field-item-help-text">{{ fromHelp }}</div>
      </div>
      <div class="col-3 filter-till">
        <label class="dx-field-item-label-text">{{ tillLabel }}:</label>
        <DxDateBox
          v-model:value="till"
          type="datetime"
          :show-clear-button="true"
          :on-value-changed="onTillChanged"
        >
          <DxValidator :validation-group="validationGroup" :validation-rules="tillRules" />
        </DxDateBox>
        <div class="dx-field-item-help-text">{{ tillHelp }}</div>
      </div>
      <div class="col-5 selected-meets">
        <label class="dx-field-item-label-text">
          Select activities(meets):<span class="dx-field-item-required-mark">&nbsp;*</span>
        </label>
        <DxTagBox
          :data-source="meetsDataSource"
          value-expr="slug"
          display-expr="display_name"
          :show-clear-button="true"
          :search-enabled="false"
          :grouped="true"
          :buttons="meetsButtons"
          :on-initialized="onMeetsBoxInitialized"
          :on-value-changed="onMeetsChanged"
        >
          <DxValidator
            name="Select activities(meets)"
            :validation-group="validationGroup"
            :validation-rules="requiredRules"
          />
        </DxTagBox>
        <div class="dx-field-item-help-text">{{ meetsHelpText }}</div>
      </div>
      <div class="col-1 duration">
        <label class="dx-field-item-label-text">duration:</label>
        <div v-show="durationVisible">
          <DxTextBox v-model:value="duration" :disabled="durationDisabled" />
        </div>
        <div class="dx-field-item-help-text">{{ durationHelp }}</div>
      </div>
      <slot />
    </div>
  </form>
</template>

<!--
  Not scoped, as the slot content is styled the same way. Every page shares one stylesheet, so the
  rules hang off this component's own class rather than `filters-dxform`, which other pages use.
-->
<style>
.meet-window-filters {
  margin-bottom: 10px;
  font-size: 12px;
}
.meet-window-filters .row {
  --bs-gutter-x: 30px;
  row-gap: 10px;
}
.meet-window-filters label {
  display: block;
  padding-bottom: 2px;
}
</style>
