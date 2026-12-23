/**
 * The four filters above the grid: their state, what each change sets off, and the choices the two
 * tag boxes offer. The choices are kept in sessionStorage, as the legacy page kept them.
 */
import { nextTick, ref, shallowRef } from 'vue';
import CustomStore from 'devextreme/data/custom_store';
import DataSource from 'devextreme/data/data_source';
import { accessItemFromSessionStorage, datagridStorageKeys } from '../../shared/utilities';
import {
  DEFAULT_MEET_HELP, addMeetRules, assembliesOf, initialFrom, initialTill, meetHelpText, queryDate,
} from '../logic';
import { get } from '../api';
import type { Dataset, MeetRules, TagGroup } from '../types';

export const OPTIONS_KEY = datagridStorageKeys.datagridAttendingmeetsListViewOpts;

const stored = (item: string) => accessItemFromSessionStorage(OPTIONS_KEY, item);
const store = (item: string, value: unknown) => accessItemFromSessionStorage(OPTIONS_KEY, item, value);

export function useFilters(
  dataset: Dataset,
  hooks: { refreshGrid: () => void; validate: () => void },
) {
  // shallowRef: the widgets echo back the value they were given, and the handlers know it by identity.
  const from = shallowRef<Date | null>(initialFrom(stored('filterFromString')));
  const till = shallowRef<Date | null>(initialTill(stored('filterTillString')));
  const meets = shallowRef<string[]>([]);
  const characters = shallowRef<string[]>([]);
  const filterMeetsByDate = ref(true);
  const meetHelp = ref(DEFAULT_MEET_HELP);
  const rules = shallowRef<MeetRules>({});
  let meetGroups: TagGroup[] = [];
  let characterGroups: TagGroup[] = [];
  // A tag box loads its source by itself too, whenever it has no items to draw its tags from. Only
  // the loads the page asked for (the first, and each reload) restore the stored choice.
  let meetsAsked = true;
  let charactersAsked = true;

  const meetsSource = new DataSource({
    key: 'slug',
    store: new CustomStore({
      key: 'slug',
      load: async () => {
        const params: Record<string, any> = { take: 999, grouping: 'assembly_name', model: 'attendingmeet' };
        if (filterMeetsByDate.value) {
          params.start = queryDate(from.value);
          params.finish = queryDate(till.value);
        }
        return (await get(dataset.meetsEndpointBySlug, params)).data;
      },
    }),
    onChanged: () => onMeetsLoaded(),
  });

  const charactersSource = new DataSource({
    key: 'slug',
    store: new CustomStore({
      key: 'slug',
      load: async () => {
        const params: Record<string, any> = { take: 9999, grouping: 'assembly_name' };
        const chosen: string[] = meets.value.length ? meets.value : stored('selectedMeetSlugs') || [];
        const assemblies = assembliesOf(chosen, rules.value);
        if (assemblies.length) params.assemblies = assemblies; // sent as assemblies[]=
        return (await get(dataset.charactersEndpoint, params)).data;
      },
    }),
    onChanged: () => onCharactersLoaded(),
  });

  /** After the widgets have taken the new value, as `form.validate()` ran. */
  const validate = () => nextTick(hooks.validate);

  function reloadMeets() {
    meetsAsked = true;
    meetsSource.reload();
  }

  function reloadCharacters() {
    charactersAsked = true;
    charactersSource.reload();
  }

  function onMeetsLoaded() {
    meetGroups = meetsSource.items() as TagGroup[];
    rules.value = addMeetRules(rules.value, meetGroups);
    if (!meetsAsked) {
      // The box reloads its list when it is cleared. With no meet chosen, every character is
      // offered again, as the legacy page asked for the characters after every load of the meets.
      if (!meets.value.length) reloadCharacters();
      return;
    }
    meetsAsked = false;
    setMeets([...(stored('selectedMeetSlugs') || [])]);
    reloadCharacters();
  }

  function onCharactersLoaded() {
    characterGroups = charactersSource.items() as TagGroup[];
    if (!charactersAsked) return;
    charactersAsked = false;
    setCharacters([...(stored('selectedCharacterSlugs') || [])]);
  }

  /** Keeps the array the widget already has when nothing differs. */
  const assign = (box: typeof meets, value: string[]) => {
    if (value.length !== box.value.length || value.some((slug, index) => slug !== box.value[index])) box.value = value;
  };

  function setMeets(value: string[]) {
    assign(meets, value);
    store('selectedMeetSlugs', value);
    validate();
    meetHelp.value = DEFAULT_MEET_HELP;
    if (!value.length) return;
    // Other meets, other characters: the choice is emptied and the list asked for again.
    const hadCharacters = characters.value.length > 0;
    setCharacters([]);
    reloadCharacters();
    if (hadCharacters) hooks.refreshGrid();
    meetHelp.value = meetHelpText(value, rules.value, navigator.language);
  }

  function setCharacters(value: string[]) {
    assign(characters, value);
    store('selectedCharacterSlugs', value);
    validate();
    if (meets.value.length && value.length) hooks.refreshGrid();
  }

  function onDateChanged(item: string, value: Date | null) {
    store(item, value ? value.toJSON() : null); // null: every row
    if (filterMeetsByDate.value) reloadMeets();
    if (meets.value.length && characters.value.length) hooks.refreshGrid();
  }

  function setFrom(value: Date | null) {
    from.value = value;
    onDateChanged('filterFromString', value);
  }

  function setTill(value: Date | null) {
    till.value = value;
    onDateChanged('filterTillString', value);
  }

  function setFilterMeetsByDate(value: boolean) {
    filterMeetsByDate.value = value;
    reloadMeets();
  }

  /** "Reset all settings": the grid resets itself. */
  function reset(now = new Date()) {
    window.sessionStorage.removeItem(OPTIONS_KEY);
    setCharacters([]);
    setMeets([]);
    setFrom(new Date(new Date(now).setHours(now.getHours() - 1)));
    setTill(new Date(new Date(now).setMonth(now.getMonth() + 1)));
  }

  return {
    from, till, meets, characters, filterMeetsByDate, meetHelp, rules,
    meetsSource, charactersSource,
    meetGroups: () => meetGroups,
    characterGroups: () => characterGroups,
    setFrom, setTill, setMeets, setCharacters, setFilterMeetsByDate, reset,
  };
}

export type Filters = ReturnType<typeof useFilters>;
