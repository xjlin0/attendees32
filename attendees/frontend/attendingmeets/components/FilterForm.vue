<!-- The date range, the meets and the characters that the grid below lists enrollments for. -->
<template>
  <form class="filters-dxform" @submit.prevent>
    <DxValidationGroup ref="group">
      <div class="row gx-4 gy-2">
        <div class="col-md-3 filter-from">
          <div class="filter-label">From (mm/dd/yyyy):</div>
          <DxDateBox type="datetime" :show-clear-button="true" :value="filters.from.value ?? undefined" @value-changed="onFrom">
            <DxValidator>
              <DxCustomRule :reevaluate="true" :validation-callback="validFrom" :message="ORDER_MESSAGE" />
            </DxValidator>
          </DxDateBox>
          <div class="filter-help">{{ dateHelp }}</div>
        </div>

        <div class="col-md-3 filter-till">
          <div class="filter-label">Till(exclude):</div>
          <DxDateBox type="datetime" :show-clear-button="true" :value="filters.till.value ?? undefined" @value-changed="onTill">
            <DxValidator>
              <DxCustomRule :reevaluate="true" :validation-callback="validTill" :message="ORDER_MESSAGE" />
            </DxValidator>
          </DxDateBox>
          <div class="filter-help">{{ dateHelp }}</div>
        </div>

        <div class="col-md-6 selected-meets">
          <div class="filter-label">Select activities(meets): <span class="filter-required">*</span></div>
          <DxTagBox
            value-expr="slug"
            display-expr="display_name"
            :show-clear-button="true"
            :search-enabled="false"
            :grouped="true"
            :buttons="meetButtons"
            :data-source="filters.meetsSource"
            :value="filters.meets.value"
            @value-changed="onMeets"
          >
            <DxValidator>
              <DxRequiredRule />
            </DxValidator>
          </DxTagBox>
          <div class="filter-help">{{ filters.meetHelp.value }}</div>
        </div>

        <div class="col-12 selected-characters">
          <div class="filter-label">Select characters: <span class="filter-required">*</span></div>
          <DxTagBox
            value-expr="slug"
            display-expr="display_name"
            :show-clear-button="true"
            :search-enabled="false"
            :grouped="true"
            :buttons="characterButtons"
            :data-source="filters.charactersSource"
            :value="filters.characters.value"
            @value-changed="onCharacters"
          >
            <DxValidator>
              <DxRequiredRule />
            </DxValidator>
          </DxTagBox>
          <div class="filter-help">Select one or more characters to filter results</div>
        </div>
      </div>
    </DxValidationGroup>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { DxDateBox } from 'devextreme-vue/date-box';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { DxValidationGroup } from 'devextreme-vue/validation-group';
import { DxCustomRule, DxRequiredRule, DxValidator } from 'devextreme-vue/validator';
import { allSlugs, fromIsValid, tillIsValid } from '../logic';
import type { Filters } from '../composables/useFilters';

const props = defineProps<{ filters: Filters }>();

const ORDER_MESSAGE = 'filter date "Till" is earlier than "From"';
const dateHelp = `mm/dd/yyyy in ${Intl.DateTimeFormat().resolvedOptions().timeZone} timezone`;
const group = ref<InstanceType<typeof DxValidationGroup>>();

// The other date is read from the state, to the minute, as the legacy page read the other box.
const validFrom = (e: { value: Date | null }) => fromIsValid(e.value, props.filters.till.value);
const validTill = (e: { value: Date | null }) => tillIsValid(e.value, props.filters.from.value);

const selectAll = (title: string, onClick: () => void) => [
  'clear',
  {
    name: 'selectAll',
    stylingMode: 'outlined',
    location: 'after' as const,
    options: { icon: 'fas fa-solid fa-check-double', type: 'default', elementAttr: { title }, onClick },
  },
];
// Constants, so that a re-render does not hand the widgets "new" buttons.
const meetButtons = selectAll('select all meets', () => props.filters.setMeets(allSlugs(props.filters.meetGroups())));
const characterButtons = selectAll('select all characters', () =>
  props.filters.setCharacters(allSlugs(props.filters.characterGroups())),
);

// A widget also reports the values it was just given; only what differs from the state is a change.
const sameDate = (a?: Date | null, b?: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

function onFrom(e: { value?: any }) {
  if (!sameDate(e.value, props.filters.from.value)) props.filters.setFrom(e.value ?? null);
}
function onTill(e: { value?: any }) {
  if (!sameDate(e.value, props.filters.till.value)) props.filters.setTill(e.value ?? null);
}
function onMeets(e: { value?: string[] }) {
  if (!sameList(e.value || [], props.filters.meets.value)) props.filters.setMeets(e.value || []);
}
function onCharacters(e: { value?: string[] }) {
  if (!sameList(e.value || [], props.filters.characters.value)) props.filters.setCharacters(e.value || []);
}

defineExpose({
  validate: () => (group.value as any)?.instance?.validate(),
});
</script>

<style scoped>
.filters-dxform { font-size: 12px; margin-bottom: 1rem; }
.filter-label { margin-bottom: 2px; }
.filter-required { color: #d9534f; }
.filter-help { font-style: italic; margin-top: 2px; }
</style>
