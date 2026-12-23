/**
 * What the page's components share: the endpoints and flags Django rendered, the request function,
 * the editing switch and the record being edited.
 */
import { reactive } from 'vue';
import notify from 'devextreme/ui/notify';
import { csrfToken, HttpError, request, type RequestOptions } from '../shared/http';

export interface Division {
  id: number;
  display_name: string;
  infos: { show_attendee_infos?: Record<string, boolean> };
}

export interface GridHandle {
  refresh: () => void;
}

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export const toast = (message: string, type: ToastType, displayTime: number) =>
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, displayTime);

export const readJson = <T>(id: string, fallback: T): T => {
  const text = document.getElementById(id)?.textContent;
  return text ? (JSON.parse(text) as T) : fallback;
};

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Request Entity Too Large',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/** A failed request, worded as the grids' error row always worded it (the HTTP status text). */
export const gridError = (error: unknown) =>
  new Error(error instanceof HttpError ? STATUS_TEXT[error.status] || 'error' : 'Unspecified network error');

export function createPage(dataset: DOMStringMap) {
  const attendeeId = dataset.targetingAttendeeId || '';
  const isNew = attendeeId === 'new';
  const divisions = readJson<Division[]>('user-organization-divisions', []);
  const pastsToAdd = readJson<Record<string, number>>('organization-pasts-to-add', {});
  const allowedUrlNames = readJson<Record<string, unknown>>('user-api-allowed-url-names', {});

  /** Every request names the record it is about, reads included. */
  const api = <T = any>(url: string, options: RequestOptions = {}) =>
    request<T>(url, {
      ...options,
      headers: { 'X-CSRFToken': csrfToken(), 'X-Target-Attendee-Id': attendeeId, ...options.headers },
    });

  return {
    dataset: dataset as Record<string, string>,
    attendeeId,
    isNew,
    api,
    attendeeUrl: isNew ? dataset.attendeeEndpoint! : `${dataset.attendeeEndpoint}${attendeeId}/`,
    userAttendeeId: document.body.dataset.userAttendeeId || '',
    allowed: (apiUrlName?: string) => (apiUrlName ? apiUrlName in allowedUrlNames : true),
    canSeeAllAttendees: !!dataset.seeAllAttendees,
    divisions,
    divisionNames: Object.fromEntries(divisions.map((d) => [d.id, d.display_name])) as Record<number, string>,
    divisionShows: Object.fromEntries(divisions.map((d) => [d.id, d.infos.show_attendee_infos || {}])) as Record<
      number,
      Record<string, boolean>
    >,
    grades: readJson<string[]>('organization-grade-converter', []).map((label, id) => ({ id, label })),
    pastsToAdd,
    pastCategories: new Set<number>(Object.values(pastsToAdd)),

    state: reactive({
      /** A new record starts editable; an existing one is read until the switch is on. */
      editing: isNew,
      /** The grids get their editing options only once the switch has been used. */
      switched: false,
      loading: true,
    }),

    /** The record as the API returned it (or the blank one being filled in). Not reactive: widgets own it. */
    record: {} as any,

    /** Shared by the family and relationship grids' edit popups. */
    upload: {
      /** The file picker of the popup last opened. */
      uploader: null as any,
      /** The popup was last opened on the person's own row. */
      editingSelf: false,
      /** "Comment" and "Secret?" as last typed. */
      typed: { comment: null as unknown, show_secret: undefined as unknown },
    },

    /** The widgets that other parts of the page reach, registered by their components. */
    grids: {} as Partial<Record<'family' | 'relationship' | 'education' | 'status' | 'note' | 'attendingMeet' | 'duplicates', GridHandle>>,
  };
}

export type Page = ReturnType<typeof createPage>;
