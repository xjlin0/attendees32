/** The read-only stores behind the page's dropdowns and lookups. */
import CustomStore from 'devextreme/data/custom_store';
import { lookupArgs } from '../logic/search';
import { gridError, type Page } from '../page';

const searchParams = (options: any) =>
  options.searchValue
    ? { searchValue: options.searchValue, searchExpr: options.searchExpr, searchOperation: options.searchOperation }
    : {};

const titleFilter = (options: any, field: string) =>
  options.searchValue ? { filter: JSON.stringify([field, options.searchOperation, options.searchValue]) } : {};

const LOOKUP_TIMEOUT = 7000;

/** Organization divisions, read whole. */
export const divisionsRawStore = (page: Page) =>
  new CustomStore({
    key: 'id',
    loadMode: 'raw',
    load: () => page.api(page.dataset.divisionsEndpoint).then((response) => response.data),
  });

/** "Family" of a new person: the existing ones, after "Create a brand new family". */
export const newPersonFamilyStore = (page: Page) => {
  const newFamily = { id: 'new', display_name: 'Create a brand new family' };
  const url = page.dataset.attendeeFamiliesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      page.api(url, { data: { categoryId: 0, ...searchParams(options) } }).then((result) => [newFamily, ...result.data]),
    byKey: (key: any) =>
      key === 'new' ? Promise.resolve(newFamily) : page.api(`${url}${key}/`, { data: { categoryId: 0 } }),
  });
};

export const newPersonRoleStore = (page: Page) =>
  new CustomStore({
    key: 'id',
    load: (options: any) =>
      page.api(page.dataset.relationsEndpoint, {
        data: { take: 999, category_id: 0, ...titleFilter(options, 'title') },
      }),
  });

export const joinCharacterStore = (page: Page, meetId: string) => {
  const url = page.dataset.organizationalCharactersEndpoint;
  return new CustomStore({
    key: 'slug',
    load: (options: any) =>
      page.api(url, {
        data: {
          take: 999,
          'meetIds[]': meetId,
          ...(options.searchValue
            ? { searchValue: options.searchValue, searchOperation: options.searchOperation, searchExpr: 'display_name' }
            : {}),
        },
      }),
    byKey: (slug: any) => page.api(url, { data: { slug } }).then((result) => result.data),
  });
};

/** The duplicates grid's "division" column. */
export const divisionLookupStore = (page: Page) => {
  const url = page.dataset.divisionsEndpoint;
  return new CustomStore({
    key: 'id',
    load: () => page.api(url),
    byKey: (key: any) => page.api(url, { data: { division_id: key } }).then((result) => result.data),
  });
};

/** The "group" column of the family and relationship grids. Reports the first one for new rows. */
export const folkStore = (page: Page, categoryId: number, onFirst: (id: string) => void) => {
  const url = page.dataset.attendeeFamiliesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      page.api(url, { data: { categoryId, ...searchParams(options) } }).then((result) => {
        if (result.data?.[0]) onFirst(result.data[0].id);
        return result.data;
      }),
    byKey: (key: any) => page.api(`${url}${key}/`, { data: { categoryId } }),
  });
};

export const relationStore = (page: Page, categoryId: number) => {
  const url = page.dataset.relationsEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      page.api(url, {
        data: {
          take: 999,
          category_id: categoryId,
          relative: categoryId === 0, // limits the family / other roles
          ...titleFilter(options, 'title'),
        },
      }),
    byKey: (key: any) => page.api(url, { data: { relation_id: key } }).then((result) => result.data),
  });
};

// Both grids ask for the same list while the page starts: one request answers both.
const relatedInFlight = new Map<string, Promise<any>>();

export const relatedAttendeeStore = (page: Page) => {
  const url = page.dataset.relatedAttendeesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => {
      // only what the dropdown shows, not each one's families
      const params = { take: 30, fields: 'lookup', ...titleFilter(options, 'infos__names') };
      const key = JSON.stringify(params);
      if (!relatedInFlight.has(key)) {
        relatedInFlight.set(
          key,
          page.api(url, { data: params }).finally(() => relatedInFlight.delete(key)),
        );
      }
      return relatedInFlight.get(key)!.then((result) => result.data);
    },
    byKey: (id: any) => page.api(`${url}${id}/`, { data: { fields: 'lookup' } }),
  });
};

const timedLoad = (page: Page, url: string, options: any) =>
  page
    .api(url, { data: lookupArgs(options), signal: AbortSignal.timeout(LOOKUP_TIMEOUT) })
    .catch((error) => {
      console.log('ajax error here is response: ', error);
      throw new Error('Data Loading Error, probably time out?');
    });

const loadResult = (data: any[], result: any) => ({
  data,
  totalCount: result.totalCount,
  summary: result.summary,
  groupCount: result.groupCount,
});

/** "Registrant" of the attending popup: a search over everyone, plus the current registrant. */
export const registrantStore = (page: Page, currentRegistrant: () => unknown) => {
  const url = page.dataset.attendeeEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      timedLoad(page, url, options).then((result) => {
        const registrant = currentRegistrant() || null;
        return loadResult(registrant ? result.data.concat([registrant]) : result.data, result);
      }),
    byKey: (key: any) => page.api(`${url}${key}/`),
  });
};

/** "Address" of the place popup. When only viewing, the place's own address is all there is. */
export const addressStore = (page: Page, currentPlace: () => any) => {
  const url = page.dataset.addressesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      !page.state.editing
        ? Promise.resolve([currentPlace().address])
        : timedLoad(page, url, options).then((result) =>
            loadResult(result.data.concat([currentPlace().place]), result),
          ),
    byKey: (key: any) =>
      !page.state.editing && currentPlace()
        ? Promise.resolve([currentPlace().address])
        : page.api(url, { data: { id: key } }).then((result) => result.data),
  });
};

export const stateStore = (page: Page) => {
  const url = page.dataset.statesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => timedLoad(page, url, options).then((result) => loadResult(result.data, result)),
    byKey: (key: any) => page.api(url, { data: { id: key } }).then((result) => result.data),
  });
};

export const assemblyRawStore = (page: Page) =>
  new CustomStore({
    key: 'id',
    loadMode: 'raw',
    load: () =>
      page.api(page.dataset.assembliesEndpoint).then(
        (response) => response.data,
        (error) => {
          throw gridError(error);
        },
      ),
  });
