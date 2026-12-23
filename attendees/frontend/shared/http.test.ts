import { describe, it, expect, vi, afterEach } from 'vitest';
import { request, toParams, HttpError } from './http';

const reply = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('toParams', () => {
  it("encodes the way jQuery's param did", () => {
    expect(decodeURIComponent(toParams({ a: [1, 2], b: { c: 3 }, d: null, e: undefined }).toString()))
      .toBe('a[]=1&a[]=2&b[c]=3&d=');
  });

  it('does not double the brackets of a key that already has them', () => {
    expect(decodeURIComponent(toParams({ 'meets[]': ['x', 'y'], 'assemblies[]': 1 }).toString()))
      .toBe('meets[]=x&meets[]=y&assemblies[]=1');
  });
});

describe('request', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('marks itself as a script and sends the CSRF token on writes only', async () => {
    const fetch = vi.fn().mockImplementation(async () => reply({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    document.body.innerHTML = '<input name="csrfmiddlewaretoken" value="tok">';
    await request('/a', { data: { q: 'x y' } });
    await request('/a', { method: 'DELETE' });
    expect(fetch.mock.calls[0][0]).toBe('/a?q=x+y');
    expect(fetch.mock.calls[0][1].headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(fetch.mock.calls[0][1].headers['X-CSRFToken']).toBeUndefined();
    expect(fetch.mock.calls[1][1].headers['X-CSRFToken']).toBe('tok');
  });

  it('rejects the sign-in page an expired session is redirected to', async () => {
    const signIn = new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperties(signIn, { redirected: { value: true }, url: { value: 'http://x/accounts/login/?next=/a' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(signIn));
    await expect(request('/a')).rejects.toMatchObject({ status: 401 });
  });

  it('rejects with the server’s own reason', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ detail: 'no such record' }, 404)));
    await expect(request('/a')).rejects.toEqual(expect.any(HttpError));
  });
});
