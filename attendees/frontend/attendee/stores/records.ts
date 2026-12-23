/** The stores the grids read and write: relationships, pasts and activities. */
import CustomStore from 'devextreme/data/custom_store';
import { folkInsertBody, folkUpdateBody, isBigFile, type FolkUpload } from '../logic/folk';
import { cleanPartialDate } from '../logic/rules';
import { gridError, toast, type Page } from '../page';

const UPLOAD_TIMEOUT = 120000;

/** Resolves like jQuery did: success toast, or the status text in the grid's error row. */
const saved = <T>(promise: Promise<T>, message: string, type: 'success' | 'info' = 'success') =>
  promise.then(
    (result) => {
      toast(message, type, 2000);
      return result;
    },
    (error) => {
      throw gridError(error);
    },
  );

export interface FolkStoreHooks {
  upload: () => FolkUpload;
  /** Shows / hides the grid's "Uploading..." panel around a large file. */
  busy: (on: boolean) => void;
}

export const familyAttendeeStore = (page: Page, categoryId: number, displayName: string, hooks: FolkStoreHooks) => {
  const url = page.dataset.familyAttendeesEndpoint;
  const send = (target: string, method: string, form: FormData, ok: string, failed: string, logged: string) =>
    page.api(target, { method, form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT) }).then(
      (result) => {
        hooks.busy(false);
        toast(ok, 'success', 2000);
        return result;
      },
      (error) => {
        hooks.busy(false);
        console.log(logged, error);
        toast(failed, 'error', 5000);
        throw gridError(error);
      },
    );
  const prepare = (upload: FolkUpload) => {
    if (isBigFile(upload.file)) hooks.busy(true);
    return upload;
  };

  return new CustomStore({
    key: 'id',
    load: () => page.api(url, { data: { categoryId } }).then((result) => result.data),
    byKey: (key: any) => page.api(url, { data: { familyattendee_id: key, categoryId } }),
    update: (key: any, values: any) =>
      send(
        `${url}${key}/`,
        'PATCH',
        folkUpdateBody(values, prepare(hooks.upload())),
        'update success, please reload page if changing family',
        'update folk attendee error, please try again, did someone create the same relationship secretly?',
        'Failed to update data of folk attendee, response: ',
      ),
    insert: (values: any) => {
      const upload = hooks.upload();
      if ('file' in values) prepare(upload);
      return send(
        url,
        'POST',
        folkInsertBody(values, upload),
        'Create success, please find the new attendee in the table',
        'creating folk attendee error, please try again, did someone create the same relationship secretly?',
        'Failed to create folk attendee, response: ',
      );
    },
    remove: (key: any) =>
      saved(page.api(`${url}${key}/`, { method: 'DELETE' }), `${displayName} member removed successfully`, 'info'),
  });
};

export const categoryStore = (page: Page, type: string) => {
  const url = page.dataset.categoriesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => page.api(url, { data: { ...options, take: 999, type } }),
    byKey: (key: any) => page.api(`${url}${key}/`),
  });
};

export type PastType = 'education' | 'status' | 'note';

export const pastStore = (page: Page, type: PastType, onLoaded: (pasts: any[]) => void) => {
  const url = page.dataset.pastsEndpoint;
  const one = (key: any) => `${url}${key}/?${new URLSearchParams({ category__type: type })}`;
  return new CustomStore({
    key: 'id',
    load: () =>
      page.api(url, { data: { category__type: type } }).then((result) => {
        onLoaded(result.data);
        return result.data;
      }),
    byKey: (key: any) => page.api(`${url}${key}/`).then((result) => result.data),
    update: (key: any, values: any) => {
      if ('when' in values) values.when = cleanPartialDate(values.when);
      return saved(page.api(one(key), { method: 'PATCH', json: values }), `update ${type} success`);
    },
    insert: (values: any) => {
      const subject = { content_type: page.dataset.attendeeContenttypeId, object_id: page.attendeeId };
      return saved(page.api(url, { method: 'POST', json: { ...values, ...subject } }), `Create ${type} success`).then(
        (result) => {
          if (type === 'status') page.grids.attendingMeet?.refresh();
          return result;
        },
      );
    },
    remove: (key: any) => saved(page.api(one(key), { method: 'DELETE' }), `removed ${type} success`, 'info'),
  });
};

export const attendingMeetStore = (page: Page) => {
  const url = page.dataset.attendingmeetsEndpoint;
  return new CustomStore({
    key: 'id',
    load: () => page.api(url),
    byKey: (key: any) => page.api(`${url}${key}/`).then((result) => result.data),
    update: (key: any, values: any) =>
      saved(page.api(`${url}${key}/`, { method: 'PATCH', json: values }), 'update attendingmeet success'),
    insert: (values: any) =>
      saved(
        page.api(url, { method: 'POST', json: values }),
        'Create success, please find the new activity in the table',
      ).then((result) => {
        page.grids.status?.refresh();
        return result;
      }),
    remove: (key: any) =>
      saved(page.api(`${url}${key}/`, { method: 'DELETE' }), 'removed AttendingMeet success', 'info'),
  });
};

/* The lookup columns of the activity grid. */

const plain = (page: Page, url: string) => (key: any) => page.api(`${url}${key}/`);

export const attendingStore = (page: Page) => {
  const url = page.dataset.attendingsEndpoint;
  return new CustomStore({
    key: 'id',
    load: () => page.api(url),
    byKey: (key: any) => (key ? page.api(`${url}${key}/`) : Promise.resolve(undefined)),
  });
};

export const assemblyStore = (page: Page) => {
  const url = page.dataset.assembliesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => page.api(url, { data: options }).then((response) => response.data),
    byKey: (key: any) => (key ? page.api(`${url}${key}/`) : Promise.resolve(undefined)),
  });
};

/** A store whose `filter` object (set by the column) becomes query parameters. */
const spreadFilter = (options: any, extra: Record<string, unknown> = {}) => {
  const { filter, ...rest } = options;
  return filter ? { ...rest, ...filter, ...extra } : rest;
};

export const meetStore = (page: Page, onMeets: (meets: any[]) => void) => {
  const url = page.dataset.meetsEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) =>
      page.api(url, { data: spreadFilter(options, { model: 'attendingmeet' }) }).then((result) => {
        if (result.data) onMeets(result.data);
        return result.data;
      }),
    byKey: plain(page, url),
  });
};

export const characterStore = (page: Page) => {
  const url = page.dataset.charactersEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => page.api(url, { data: spreadFilter(options) }).then((result) => result.data),
    byKey: plain(page, url),
  });
};

export const attendanceCategoryStore = (page: Page) => {
  const url = page.dataset.categoriesEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => page.api(url, { data: { ...options, type: 'attendance' } }),
    byKey: plain(page, url),
  });
};

export const teamStore = (page: Page) => {
  const url = page.dataset.teamsEndpoint;
  return new CustomStore({
    key: 'id',
    load: (options: any) => page.api(url, { data: spreadFilter(options) }),
    byKey: plain(page, url),
  });
};
