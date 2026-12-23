<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import { DxButton } from 'devextreme-vue/button';
import { DxCheckBox } from 'devextreme-vue/check-box';
import { DxSwitch } from 'devextreme-vue/switch';
import { DxTagBox } from 'devextreme-vue/tag-box';
import { DxValidator } from 'devextreme-vue/validator';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import MeetWindowFilters from '../shared/MeetWindowFilters.vue';
import { request } from '../shared/http';
import {
  accessItemFromSessionStorage,
  clearGridStatesInSessionStorage,
  datagridStorageKeys,
  setEditingEnabled,
} from '../shared/utilities';
import {
  allGroupedSelected,
  groupedSlugs,
  responseText,
  setList,
  toQueryDate,
  toStoreError,
  type Meet,
} from '../shared/occasionLogic';
import { centeredNotify } from '../shared/occasionUi';
import AttendancesGrid from './components/AttendancesGrid.vue';

const props = defineProps<{ dataset: Record<string, string> }>();

const VALIDATION_GROUP = 'attendanceFilters';
const STORAGE_KEY = datagridStorageKeys.attendancesListViewOpts;
const canWrite = props.dataset.userCanWrite === 'true';
const endpoints = {
  attendances: props.dataset.attendancesEndpoint,
  attendings: props.dataset.attendingsEndpoint,
  gatherings: props.dataset.gatheringsEndpoint,
  characters: props.dataset.charactersEndpoint,
  assemblies: props.dataset.assembliesEndpoint,
  meetsById: props.dataset.meetsEndpointById,
  categories: props.dataset.categoriesEndpoint,
  teams: props.dataset.teamsEndpoint,
};

// Remove the saved search text, keeping the column arrangement.
clearGridStatesInSessionStorage(datagridStorageKeys.attendancesListView);
setEditingEnabled(false);

const filterByDate = ref(true);
const editing = ref(false);
const generateDisabled = ref(true);
const filtersRef = shallowRef<InstanceType<typeof MeetWindowFilters> | null>(null);
const gridRef = shallowRef<InstanceType<typeof AttendancesGrid> | null>(null);
let characters: string[] = [];
let charactersBox: any = null;

const stored = (key: string) => accessItemFromSessionStorage(STORAGE_KEY, key);
const meets = () => filtersRef.value?.meets() ?? [];
/** The chosen meets, or the remembered ones while none is chosen. */
const rememberedMeets = (): string[] | undefined => (meets().length ? meets() : stored('selectedMeetSlugs'));

const charactersDataSource = new DataSource({
  store: new CustomStore({
    key: 'slug',
    load: async () => {
      const params: Record<string, any> = { take: 9999, grouping: 'assembly_name' };
      const assemblies = new Set(
        (rememberedMeets() || []).flatMap((slug) => filtersRef.value?.meetBySlug(slug)?.assembly ?? []),
      );
      if (assemblies.size) setList(params, 'assemblies', [...assemblies]);
      let result: any;
      try {
        result = await request(props.dataset.charactersEndpoint, { data: params });
      } catch (error) {
        throw toStoreError(error);
      }
      // Select the remembered characters again, once the box has the new list.
      setTimeout(() => charactersBox?.option('value', stored('selectedCharacterSlugs') || []));
      return result.data;
    },
  }),
  key: 'slug',
});

const gridFilters = {
  meets,
  characters: () => characters,
  from: () => filtersRef.value?.from() ?? null,
  till: () => filtersRef.value?.till() ?? null,
  rememberedMeets,
  meetBySlug: (slug: string): Meet | undefined => filtersRef.value?.meetBySlug(slug),
  meetById: (id: number): Meet | undefined => filtersRef.value?.meetById(id),
};

const readyToGenerate = (): boolean => {
  const filters = filtersRef.value!;
  const from = filters.from();
  const till = filters.till();
  return Boolean(
    filters.ruleCount() &&
      editing.value &&
      filters.validate() &&
      till &&
      (from ? till > from : true) &&
      filters.meets().length === 1 &&
      filters.duration() > 0 &&
      allGroupedSelected(charactersBox?.option('items'), charactersBox?.option('value')),
  );
};

const updateGenerateButton = () => {
  if (canWrite) generateDisabled.value = !readyToGenerate();
};

const refreshGrid = () => {
  if (meets().length && characters.length) gridRef.value?.refresh();
};

const onTillChanged = () => {
  updateGenerateButton();
  refreshGrid();
};

const onCharactersChanged = (e: any) => {
  characters = e.value || [];
  accessItemFromSessionStorage(STORAGE_KEY, 'selectedCharacterSlugs', e.value);
  filtersRef.value?.validate();
  updateGenerateButton();
  refreshGrid();
};

const onMeetsChanged = (chosen: string[]) => {
  generateDisabled.value = true;
  if (!chosen.length) return;
  // The characters on offer depend on the meets' assemblies.
  charactersBox?.option('value', []);
  charactersDataSource.reload();
  const filters = filtersRef.value!;
  if (chosen.length === 1 && filters.ruleCount() && editing.value && filters.duration() > 0) {
    generateDisabled.value = false;
  }
};

const onEditingChanged = (e: any) => {
  editing.value = e.value;
  setEditingEnabled(e.value);
  gridRef.value?.setEditing(e.value);
  generateDisabled.value = e.value ? !readyToGenerate() : true;
};

const resetFilters = () => {
  window.sessionStorage.removeItem(STORAGE_KEY);
  charactersBox.option('value', []);
  filtersRef.value!.clearMeets();
  filtersRef.value!.resetWindow();
};

const generate = async () => {
  const filters = filtersRef.value!;
  const till = filters.till();
  if (
    !till ||
    !window.confirm(
      'Are you sure to auto generate all attendances of the chosen meet before the filtered date from character defined in the enrollment?',
    )
  ) {
    return;
  }
  const params: Record<string, any> = {
    begin: toQueryDate(filters.from()) || new Date().toISOString(),
    end: toQueryDate(till),
  };
  const ruleCount = filters.ruleCount();
  if (ruleCount && ruleCount < 2) params.duration = filters.duration();
  const chosen = filters.meets();
  if (!(params.end && filters.validate() && chosen.length === 1)) {
    centeredNotify(
      "Can't generate, Please select one single meet with duration, and Filter 'till' earlier than filter 'from'",
      'error',
      2000,
    );
    return;
  }
  params.meet_slug = chosen[0];
  try {
    const result: any = await request(props.dataset.seriesAttendancesEndpoint, { method: 'POST', json: params });
    centeredNotify(
      `Batch processed, ${result.gathering_created} gatherings and ${result.attendance_created} attendances successfully created between ${new Date(result.begin).toLocaleString()} & ${new Date(result.end).toLocaleString()}`,
      'success',
      3000,
    );
  } catch (error) {
    centeredNotify(responseText(error), 'error', 5000);
  } finally {
    gridRef.value?.refresh(); // some attendances may have been generated even on errors
  }
};

const selectAllCharacters = () => charactersBox.option('value', groupedSlugs(charactersBox.option('items')));
const charactersButtons = [
  'clear',
  {
    name: 'selectAll',
    stylingMode: 'outlined',
    location: 'after',
    options: {
      icon: 'fas fa-solid fa-check-double',
      type: 'default',
      elementAttr: { title: 'select all characters' },
      onClick: selectAllCharacters,
    },
  },
];
const requiredRules = [{ type: 'required' }];
const onCharactersBoxInitialized = (e: any) => (charactersBox = e.component);

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

onMounted(() => {
  // The browser suites select every meet through this.
  const attendees = ((window as any).Attendees ||= {});
  attendees.attendances = { selectAllMeets: () => filtersRef.value?.selectAllMeets() };
});
</script>

<template>
  <div class="attendance-container">
    <div class="d-flex justify-content-between">
      <div class="d-flex">
        <h3>All Attendances</h3>
      </div>
      <div>
        <DxCheckBox
          id="custom-control-filter-meets-checkbox"
          v-model:value="filterByDate"
          text="Filter meets by date/time"
          hint="When checked, the dropdown list of Meets will be filtered based on the From/Till date&time"
        />
      </div>
      <template v-if="canWrite">
        <DxSwitch
          id="custom-control-edit-switch"
          :value="false"
          switched-off-text="Editing disabled"
          switched-on-text="Editing enabled"
          hint="Toggle Editing mode"
          width="18%"
          height="110%"
          :on-value-changed="onEditingChanged"
        />
        <div class="d-flex">
          <DxButton
            id="generate-attendances"
            :disabled="generateDisabled"
            text="Generate Attendances & Gatherings"
            height="1.5rem"
            hint="Generate gatherings from existing event schedule and attendances based on attendingmeet. Disabled when multiple meets selected, &quot;Till&quot; empty or not all characters selected."
            :on-click="generate"
          />
        </div>
      </template>
      <div v-else id="user-cannot-write">Editing forbidden</div>
    </div>

    <MeetWindowFilters
      ref="filtersRef"
      :storage-key="STORAGE_KEY"
      :validation-group="VALIDATION_GROUP"
      :meets-endpoint="dataset.meetsEndpointBySlug"
      model="attendance"
      :filter-by-date="filterByDate"
      till-label="Till(excluded)"
      :from-help="`Gathering from mm/dd/yyyy in ${TIME_ZONE} time`"
      :till-help="`Gathering till mm/dd/yyyy in ${TIME_ZONE} time`"
      meets-help="Can't show schedules when multiple selected. Select single one to view its schedules. Please notice that certain ones have NO attendances purposely"
      @from-changed="refreshGrid"
      @till-changed="onTillChanged"
      @meets-changed="onMeetsChanged"
    >
      <div class="col-12 selected-characters">
        <label class="dx-field-item-label-text">
          Select characters:<span class="dx-field-item-required-mark">&nbsp;*</span>
        </label>
        <DxTagBox
          :data-source="charactersDataSource"
          value-expr="slug"
          display-expr="display_name"
          :show-clear-button="true"
          :search-enabled="false"
          :grouped="true"
          :buttons="charactersButtons"
          :on-initialized="onCharactersBoxInitialized"
          :on-value-changed="onCharactersChanged"
        >
          <DxValidator
            name="Select characters"
            :validation-group="VALIDATION_GROUP"
            :validation-rules="requiredRules"
          />
        </DxTagBox>
        <div class="dx-field-item-help-text">Select one or more characters to filter results</div>
      </div>
    </MeetWindowFilters>

    <AttendancesGrid ref="gridRef" :endpoints="endpoints" :filters="gridFilters" @reset-filters="resetFilters" />
  </div>
</template>
