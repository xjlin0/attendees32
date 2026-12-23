/**
 * The requests jQuery used to make. Django's views tell scripts from browsers by
 * `X-Requested-With`, and writes need the CSRF token, so every call goes through here.
 */
export class HttpError extends Error {
  // Not named `url`: DevExtreme grids print an error's `url` as a link to its documentation.
  constructor(public status: number, public body: any, public requestUrl: string) {
    super((body && (body.detail || body.primary)) || `${status} ${requestUrl}`);
  }
}

export const csrfToken = (): string =>
  document.querySelector<HTMLInputElement>('input[name="csrfmiddlewaretoken"]')?.value ||
  decodeURIComponent(/(?:^|; )csrftoken=([^;]*)/.exec(document.cookie)?.[1] || '');

/** jQuery's param encoding: `{a: [1], 'd[]': [3], b: {c: 2}}` -> `a[]=1&d[]=3&b[c]=2`. Server code was written against this shape. */
export function toParams(data: Record<string, any>): URLSearchParams {
  const params = new URLSearchParams();
  const append = (key: string, value: any) =>
    params.append(key, value === null || value === undefined ? '' : value instanceof Date ? value.toISOString() : String(value));
  const walk = (prefix: string, value: any) => {
    if (Array.isArray(value)) {
      // a key already written as `name[]` takes its elements as they are, as jQuery did
      value.forEach((v, i) =>
        prefix.endsWith('[]') ? append(prefix, v) : walk(`${prefix}[${v !== null && typeof v === 'object' ? i : ''}]`, v),
      );
    } else if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      Object.entries(value).forEach(([k, v]) => walk(`${prefix}[${k}]`, v));
    } else {
      append(prefix, value);
    }
  };
  Object.entries(data).forEach(([k, v]) => v !== undefined && walk(k, v));
  return params;
}

export interface RequestOptions {
  method?: string;
  /** Query string for GET; otherwise a form-encoded body, as jQuery sent by default. */
  data?: Record<string, any>;
  /** A JSON body. */
  json?: unknown;
  /** A multipart body (file uploads). */
  form?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function request<T = any>(url: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/javascript, */*; q=0.01',
    ...options.headers,
  };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers['X-CSRFToken'] ??= csrfToken();

  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  } else if (options.data) {
    if (method === 'GET' || method === 'HEAD') {
      const query = toParams(options.data).toString();
      if (query) url += (url.includes('?') ? '&' : '?') + query;
    } else {
      body = toParams(options.data);
    }
  }

  const response = await fetch(url, { method, headers, body, credentials: 'same-origin', signal: options.signal });
  const text = await response.text();
  let parsed: any = text;
  if (text && (response.headers.get('content-type') || '').includes('json')) parsed = JSON.parse(text);
  if (!response.ok) throw new HttpError(response.status, parsed, url);
  // An expired session redirects to the sign-in page, which arrives as a 200. jQuery failed to parse it as
  // JSON and reported an error; do not hand it to the caller as data.
  if (response.redirected && new URL(response.url).pathname.includes('/accounts/login')) {
    throw new HttpError(401, 'Your session has ended. Please sign in again.', url);
  }
  return parsed as T;
}
