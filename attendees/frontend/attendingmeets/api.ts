/** The requests the legacy page made, with the parameters it made them with. */
import { request, HttpError, type RequestOptions } from '../shared/http';
import { isNotEmpty } from '../shared/utilities';

const LOAD_OPTIONS = ['skip', 'take', 'requireTotalCount', 'requireGroupCount', 'sort', 'filter', 'totalSummary', 'group'];

/** The grid's load options as the server reads them: each one as JSON, the empty ones left out. */
export function withLoadOptions(args: Record<string, any>, loadOptions: Record<string, any>, extra: string[] = []) {
  [...LOAD_OPTIONS, ...extra].forEach((key) => {
    if (key in loadOptions && isNotEmpty(loadOptions[key])) args[key] = JSON.stringify(loadOptions[key]);
  });
  return args;
}

/**
 * jQuery's `timeout`: the request is aborted after so long. Not `AbortSignal.timeout`, which Safari
 * only has from 16; there every list load would have failed before it was sent.
 */
export function timeout(milliseconds: number): { signal: AbortSignal } {
  const abort = new AbortController();
  setTimeout(() => abort.abort(), milliseconds);
  return { signal: abort.signal };
}

/** GET with a query string, built as jQuery built it (`undefined` left out, `null` sent empty). */
export const get = <T = any>(url: string, data?: Record<string, any>, options: RequestOptions = {}): Promise<T> =>
  request<T>(url, { ...options, data });

const STATUS_TEXT: Record<number, string> = {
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

/** A write. A refusal reads in the edit popup as it did: the HTTP status text. */
export async function write<T = any>(url: string, options: RequestOptions): Promise<T> {
  try {
    return await request<T>(url, options);
  } catch (error) {
    if (error instanceof HttpError) throw new Error(STATUS_TEXT[error.status] || error.message);
    throw error;
  }
}
