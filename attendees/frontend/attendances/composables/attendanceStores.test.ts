import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAttendanceStores, type AttendanceFilters } from './attendanceStores';
import type { Meet } from '../../shared/occasionLogic';

const toasts = vi.hoisted(() => [] as { message: string; type: string }[]);
// The real one loads DevExtreme's widgets, whose theme timer outlives the test environment.
vi.mock('../../shared/occasionUi', () => ({
  centeredNotify: (message: string, type: string) => toasts.push({ message, type }),
}));

const endpoints = {
  attendances: '/api/attendances/',
  attendings: '/api/attendings/',
  gatherings: '/api/gatherings/',
  characters: '/api/characters/',
  assemblies: '/api/assemblies/',
  meetsById: '/api/meets/',
  categories: '/api/categories/',
  teams: '/api/teams/',
};

let meets: string[];
let characters: string[];
let status: number;
let fetch: ReturnType<typeof vi.fn>;

const assemblies: Record<string, number> = { sunday: 5, friday: 7, choir: 5 };
const filters: AttendanceFilters = {
  meets: () => meets,
  characters: () => characters,
  from: () => new Date('2026-01-02T03:04:56Z'),
  till: () => null,
  rememberedMeets: () => (meets.length ? meets : ['choir']),
  meetBySlug: (slug) => (slug in assemblies ? ({ assembly: assemblies[slug] } as Meet) : undefined),
};

/** A group of rows means 19 data rows fit on the 20-row page. */
const grid = { pageSize: () => 20, getDataSource: () => ({ loadOptions: () => ({ group: 'by-assembly' }) }) };
const stores = () => createAttendanceStores(endpoints, filters, () => grid);

const call = (index = 0) => {
  const [url, init] = fetch.mock.calls[index];
  const [path, query = ''] = url.split('?');
  return { path, query: [...new URLSearchParams(query)], method: init.method, body: init.body };
};

beforeEach(() => {
  meets = ['sunday', 'friday'];
  characters = ['member'];
  status = 200;
  toasts.length = 0;
  fetch = vi.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify({ data: [{ id: 9, meet: 3 }], totalCount: 1 }), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('attendances grid store', () => {
  it('asks nothing until both a meet and a character are chosen', async () => {
    characters = [];
    expect(await (stores().attendances as any).load({})).toMatchObject({ data: [], totalCount: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends the filters as jQuery did, the load options overriding the page size', async () => {
    await (stores().attendances as any).load({ take: 19, sort: [], group: [{ selector: 'g' }] });
    expect(call().query).toEqual([
      ['meets[]', 'sunday'],
      ['meets[]', 'friday'],
      ['characters[]', 'member'],
      ['start', '2026-01-02T03:04:00.000Z'],
      ['finish', ''],
      ['take', '19'],
      ['group', '[{"selector":"g"}]'],
    ]);
  });

  it('writes JSON and reports success', async () => {
    const store = stores().attendances as any;
    await store.insert({ category: 1 });
    await store.update(4, { infos: { note: 'x' } });
    await store.remove(4);
    expect([call(0), call(1), call(2)].map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', endpoints.attendances, '{"category":1}'],
      ['PATCH', '/api/attendances/4/', '{"infos":{"note":"x"}}'],
      ['DELETE', '/api/attendances/4/', undefined],
    ]);
    expect(toasts.map((toast) => toast.message)).toEqual([
      'Create attendance success',
      'update attendance success',
      'removed attendance success',
    ]);
  });

  it('rejects a refused write with the status text and no toast', async () => {
    status = 400;
    // The store answers with DevExtreme's own thenable.
    await expect(Promise.resolve((stores().attendances as any).remove(4))).rejects.toThrow('Bad Request');
    expect(toasts).toEqual([]);
  });
});

describe('lookups', () => {
  it('searches attendings within the filters, sorted the way the grid is grouped', async () => {
    await (stores().attendings as any).load({ searchValue: null, searchOperation: 'contains' });
    expect(call().query).toContainEqual(['searchValue', '']);
    expect(call().query).toContainEqual(['sort', '"by-assembly"']);
  });

  it("offers the characters of the row's assembly, else of the chosen meets", async () => {
    const { characters: lookup } = stores();
    await (lookup({ data: { gathering__meet__assembly: 8 } }).store as any).load({});
    await (lookup({}).store as any).load({});
    expect(call(0).query).toEqual([
      ['take', '9999'],
      ['assemblies[]', '8'],
    ]);
    expect(call(1).query).toEqual([
      ['take', '9999'],
      ['assemblies[]', '5'],
      ['assemblies[]', '7'],
    ]);
  });

  it("offers the gatherings of the row's meet, else of the chosen meets, and remembers each one's meet", async () => {
    const made = stores();
    await (made.gatherings({ data: { meet: 3 } }).store as any).load({});
    await (made.gatherings({}).store as any).load({});
    expect(call(0).query).toEqual([['meets[]', '3']]);
    expect(call(1).query).toEqual([
      ['meets[]', 'sunday'],
      ['meets[]', 'friday'],
    ]);
    expect(made.gatheringMeet.get(9)).toBe(3);
  });

  it("limits teams to the row's gathering, else to the chosen or remembered meets", async () => {
    const { teams } = stores();
    await (teams({ data: { gathering: 9 } }).store as any).load({});
    meets = [];
    await (teams({}).store as any).load({});
    expect(call(0).query).toEqual([
      ['take', '9999'],
      ['gathering', '9'],
    ]);
    expect(call(1).query).toEqual([
      ['take', '9999'],
      ['meets[]', 'choir'],
    ]);
  });

  it('only offers attendance categories', async () => {
    await (stores().categories().store as any).load({});
    expect(call().query).toEqual([
      ['type', 'attendance'],
      ['take', '9999'],
    ]);
  });
});
