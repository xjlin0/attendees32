/** The DevExtreme stores of the attendance grids: requests, toasts and error texts as they were before the Vue pages */
import CustomStore from 'devextreme/data/custom_store';
import notify from 'devextreme/ui/notify';
import { HttpError, request, type RequestOptions } from './http';

export type ToastType = 'success' | 'info' | 'error' | 'warning';

export function centeredNotify(message: string, type: ToastType, displayTime = 2000): void {
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, displayTime);
}

const STATUS_TEXTS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/** The text DevExtreme showed in a grid's error row for a failed jQuery request. */
export function errorText(error: unknown): string {
  if (error instanceof HttpError) return STATUS_TEXTS[error.status] || 'Unspecified network error';
  if ((error as Error)?.name === 'TimeoutError') return 'Network connection timeout';
  return 'Unspecified network error';
}

export async function api<T = any>(url: string, options: RequestOptions & { timeout?: number } = {}): Promise<T> {
  const { timeout, ...rest } = options;
  try {
    return await request<T>(url, { ...rest, signal: timeout ? AbortSignal.timeout(timeout) : undefined });
  } catch (error) {
    throw new Error(errorText(error));
  }
}

export function lookupStore(endpoint: string, load: (options: any) => Promise<any> | any): CustomStore {
  return new CustomStore({
    key: 'id',
    load,
    byKey: (key: any) => (key ? api(`${endpoint}${key}/`) : (undefined as any)),
  });
}

export interface AttendanceStoreOptions {
  endpoint: string;
  load: (loadOptions: any) => Promise<any>;
  removeUrl: (key: any) => string;
  updated?: (key: any, result: any) => void;
}

export function attendanceStore({ endpoint, load, removeUrl, updated }: AttendanceStoreOptions): CustomStore {
  return new CustomStore({
    key: 'id',
    load,
    byKey: async (key: any) => (await api(`${endpoint}${key}/`)).data,
    update: async (key: any, values: any) => {
      const result = await api(`${endpoint}${key}/`, { method: 'PATCH', json: values });
      updated?.(key, result);
      centeredNotify('update attendance success', 'success');
      return result;
    },
    insert: async (values: any) => {
      const result = await api(endpoint, { method: 'POST', json: values });
      centeredNotify('Create attendance success', 'success');
      return result;
    },
    remove: async (key: any) => {
      await api(removeUrl(key), { method: 'DELETE' });
      centeredNotify('removed attendance success', 'info');
    },
  });
}
