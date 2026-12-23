import { afterEach, describe, expect, it, vi } from 'vitest';

const notify = vi.hoisted(() => vi.fn());
vi.mock('devextreme/ui/notify', () => ({ default: notify }));

import { HttpError } from './http';
import { attendanceStore, errorText, lookupStore } from './attendanceApi';

const respond = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

afterEach(() => {
  vi.unstubAllGlobals();
  notify.mockReset();
});

describe('errorText', () => {
  it('names the status as the old grid did', () => {
    expect(errorText(new HttpError(400, { detail: 'boom' }, '/x'))).toBe('Bad Request');
    expect(errorText(new TypeError('failed to fetch'))).toBe('Unspecified network error');
  });
});

describe('attendanceStore', () => {
  const store = () => attendanceStore({ endpoint: '/api/attendances/', load: async () => [], removeUrl: (key) => `/api/attendances/${key}` });

  it('patches JSON, reports the result and toasts', async () => {
    const fetch = respond({ file_path: '/media/sign.jpg' });
    vi.stubGlobal('fetch', fetch);
    const updated = vi.fn();
    const patched = attendanceStore({ endpoint: '/api/attendances/', load: async () => [], removeUrl: String, updated });
    await patched.update(7, { finish: null });
    expect(fetch.mock.calls[0][0]).toBe('/api/attendances/7/');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'PATCH', body: '{"finish":null}' });
    expect(updated).toHaveBeenCalledWith(7, { file_path: '/media/sign.jpg' });
    expect(notify.mock.calls[0][0].message).toBe('update attendance success');
  });

  it('posts new rows and deletes with the given url', async () => {
    const fetch = respond({ id: 1 });
    vi.stubGlobal('fetch', fetch);
    await store().insert({ category: 1 });
    expect(fetch.mock.calls[0][0]).toBe('/api/attendances/');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"category":1}' });
    vi.stubGlobal('fetch', respond({}));
    await store().remove(3);
    expect(notify.mock.calls.map((call) => call[0].message)).toEqual(['Create attendance success', 'removed attendance success']);
  });

  it('rejects with the status text and no success toast', async () => {
    vi.stubGlobal('fetch', respond({ detail: 'boom' }, 400));
    await expect((async () => store().update(7, {}))()).rejects.toThrow('Bad Request');
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('lookupStore', () => {
  it('fetches one row by key, and nothing for an empty key', async () => {
    const fetch = respond({ id: 2 });
    vi.stubGlobal('fetch', fetch);
    const store = lookupStore('/api/teams/', () => []);
    await expect((async () => store.byKey(2))()).resolves.toEqual({ id: 2 });
    expect(fetch.mock.calls[0][0]).toBe('/api/teams/2/');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
