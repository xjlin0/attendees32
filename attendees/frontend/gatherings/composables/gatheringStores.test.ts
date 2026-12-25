import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGatheringStores, type GridFilters } from './gatheringStores';

const toasts = vi.hoisted(() => [] as { message: string; type: string }[]);
// The real one loads DevExtreme's widgets, whose theme timer outlives the test environment.
vi.mock('../../shared/occasionUi', () => ({
  centeredNotify: (message: string, type: string) => toasts.push({ message, type }),
}));

const endpoints = { gatherings: '/api/gatherings/', meetsById: '/api/meets/', contentTypeModels: '/api/types/' };

let meets: string[];
let fetch: ReturnType<typeof vi.fn>;

const filters: GridFilters = {
  meets: () => meets,
  from: () => null,
  till: () => new Date('2026-02-03T04:05:06Z'),
};
const grid = { state: () => ({ pageSize: 20, pageIndex: 2 }) };
const stores = () => createGatheringStores(endpoints, filters, () => grid);
const urls = () => fetch.mock.calls.map(([url]) => decodeURIComponent(url));

beforeEach(() => {
  meets = ['sunday'];
  toasts.length = 0;
  fetch = vi.fn().mockImplementation(async (url: string) => {
    const body = url.startsWith(endpoints.contentTypeModels)
      ? { data: [{ id: 64, endpoint: '/api/rooms/' }] }
      : url.startsWith('/api/rooms/7/')
        ? { id: 7, display_name: 'F207' }
        : { data: [], totalCount: 0 };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('gatherings grid store', () => {
  it('asks nothing until a meet is chosen', async () => {
    meets = [];
    expect(await (stores().gatherings as any).load({})).toMatchObject({ data: [], totalCount: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('pages by the grid state', async () => {
    await (stores().gatherings as any).load({});
    expect(urls()).toEqual([
      '/api/gatherings/?requireTotalCount=true&take=20&skip=40&meets[]=sunday&start=&finish=2026-02-03T04:05:00.000Z',
    ]);
  });

  it('reports each write', async () => {
    const store = stores().gatherings as any;
    await store.insert({ meet: 1 });
    await store.update(5, { site_id: 7 });
    await store.remove(5);
    expect(fetch.mock.calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['POST', '/api/gatherings/', '{"meet":1}'],
      ['PATCH', '/api/gatherings/5/', '{"site_id":7}'],
      ['DELETE', '/api/gatherings/5/', undefined],
    ]);
    expect(toasts).toEqual([
      { message: 'Create gathering success', type: 'success' },
      { message: 'update gathering success', type: 'success' },
      { message: 'removed gathering success', type: 'info' },
    ]);
  });
});

describe('location lookup', () => {
  it('searches where the chosen location type says, and keeps the type of the row key', async () => {
    const { locations, locationTypes, useLocationType } = stores();
    await (locationTypes as any).load({});
    useLocationType(64);
    const found = await (locations as any).byKey('7');
    expect(found.id).toBe('7');
    expect(urls()).toEqual(['/api/types/?query=location', '/api/rooms/7/']);
  });
});
