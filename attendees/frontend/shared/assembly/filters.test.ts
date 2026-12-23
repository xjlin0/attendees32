import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  allChosen,
  attendancesUrl,
  attendingsUrl,
  charactersFromUrl,
  columnToggles,
  defaultDateRange,
  fetchForGrid,
  inOptionOrder,
  lookupLoader,
  readOptions,
} from './filters';

const OPTIONS = [
  { slug: 'a', display_name: 'A' },
  { slug: 'b', display_name: 'B' },
];

afterEach(() => vi.unstubAllGlobals());

describe('choices', () => {
  it('reports them in option order, like a multiple select, and drops unknown ones', () => {
    expect(inOptionOrder(['b', 'x', 'a'], OPTIONS)).toEqual(['a', 'b']);
  });

  it('ticks "all" only when something, and everything, is chosen', () => {
    expect(allChosen(['b', 'a'], OPTIONS)).toBe(true);
    expect(allChosen(['a'], OPTIONS)).toBe(false);
    expect(allChosen([], [])).toBe(false);
  });

  it('preselects a single ?characters= and nothing for several, unknown or none', () => {
    expect(charactersFromUrl('?characters=b', OPTIONS)).toEqual(['b']);
    expect(charactersFromUrl('?characters=a&characters=b', OPTIONS)).toEqual([]);
    expect(charactersFromUrl('?characters=x', OPTIONS)).toEqual([]);
    expect(charactersFromUrl('', OPTIONS)).toEqual([]);
  });
});

describe('request URLs', () => {
  it('asks for attendings only with both a meet and a character', () => {
    expect(attendingsUrl('/e/', ['m1', 'm2'], ['c'])).toBe(
      '/e/?meets%5B%5D=m1&meets%5B%5D=m2&characters%5B%5D=c',
    );
    expect(attendingsUrl('/e/', [], ['c'])).toBeNull();
    expect(attendingsUrl('/e/', ['m'], [])).toBeNull();
  });

  it('sends the dates to the minute, before the meets and characters', () => {
    const start = new Date('2026-01-02T03:04:59.999Z');
    const finish = new Date('2026-05-06T07:08:00.000Z');
    expect(decodeURIComponent(attendancesUrl('/e/', ['m'], ['c'], start, finish)!)).toBe(
      '/e/?start=2026-01-02T03:04:00.000Z&finish=2026-05-06T07:08:00.000Z&meets[]=m&characters[]=c',
    );
  });

  it('empties the grid without a date, a meet or a character', () => {
    const date = new Date();
    expect(attendancesUrl('/e/', ['m'], ['c'], null, date)).toBeNull();
    expect(attendancesUrl('/e/', ['m'], ['c'], date, null)).toBeNull();
    expect(attendancesUrl('/e/', [], ['c'], date, date)).toBeNull();
    expect(attendancesUrl('/e/', ['m'], [], date, date)).toBeNull();
  });
});

describe('defaults and columns', () => {
  it('spans three months back to six ahead, with setMonth overflow as before', () => {
    const { start, finish } = defaultDateRange(new Date(2026, 4, 31, 10, 20, 30, 40));
    // 31 February does not exist: it rolls into March, as the legacy page did.
    expect(start).toEqual(new Date(2026, 2, 3, 10, 20));
    expect(finish).toEqual(new Date(2026, 11, 1, 10, 20));
  });

  it('toggles only the meets whose choice changed', () => {
    expect(columnToggles(['a', 'b'], ['b', 'c'])).toEqual({ hide: ['a'], show: ['c'] });
  });
});

describe('lookups', () => {
  it('rejects with the message alone, without the url the grid would print', async () => {
    const reply = (body: string, status: number) =>
      vi.fn().mockResolvedValue(new Response(body, { status, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', reply('{"detail":"boom"}', 500));
    const error = await fetchForGrid('/g/').catch((e) => e);
    expect(error.message).toBe('boom');
    expect(error.url).toBeUndefined();
    vi.stubGlobal('fetch', reply('{}', 502));
    await expect(fetchForGrid('/g/')).rejects.toThrow('Error 502');
  });

  it('takes a reply that is not JSON, like the sign-in page, for an error rather than rows', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<!DOCTYPE html>', { headers: { 'content-type': 'text/html' } })),
    );
    await expect(fetchForGrid('/g/')).rejects.toThrow('Unexpected server response');
  });

  it('waits for every filter it needs, then sends them the way jQuery did', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response('{"totalCount":0,"data":[]}', { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetch);
    let characters: string[] = [];
    const load = lookupLoader('/l/', () => ({ meets: ['m'], characters }));

    await expect(load()).resolves.toEqual([]);
    expect(fetch).not.toHaveBeenCalled();

    characters = ['c'];
    await expect(load()).resolves.toEqual({ totalCount: 0, data: [] });
    expect(decodeURIComponent(fetch.mock.calls[0][0])).toBe('/l/?meets[]=m&characters[]=c');
    expect(fetch.mock.calls[0][1].headers['X-Requested-With']).toBe('XMLHttpRequest');
  });

  it('reads the options Django rendered', () => {
    document.body.innerHTML = '<script id="o" type="application/json">[{"slug":"a","display_name":"A"}]</script>';
    expect(readOptions('o')).toEqual([{ slug: 'a', display_name: 'A' }]);
    expect(readOptions('missing')).toEqual([]);
    document.body.innerHTML = '';
  });
});
