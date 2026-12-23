import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import fx from 'devextreme/animation/fx';
import dxTagBox from 'devextreme/ui/tag_box';
import dxDataGrid from 'devextreme/ui/data_grid';
import NearestNeighbors from './NearestNeighbors.vue';
import { createNeighborsStore, neighborsArgs, mapUrl, NEIGHBORS_ERROR } from './nearestNeighborsStore';

const reply = (body: unknown, status = 200, type = 'application/json') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });

const NEIGHBORS = {
  totalCount: 2,
  data: [
    { distance: '0.1 miles', place: { id: 'p1', attendee_id: 'a1', attendee_name: 'Ann', address: { raw: '1 A St, Town', display_name: 'Home' } } },
    { distance: '2 miles', place: { id: 'p2', attendee_id: null, attendee_name: 'The <b> folk', address: { raw: null, display_name: 'Elsewhere' } } },
  ],
};
const MEETS = [
  { slug: 'youth', display_name: 'Youth Group', assembly_name: 'Youth' },
  { slug: 'choir', display_name: 'Choir', assembly_name: 'Worship' },
];

afterEach(() => vi.unstubAllGlobals());

describe('neighbors store', () => {
  it('sends paging and the chosen activities the way jQuery did', () => {
    expect(neighborsArgs({})).toEqual({ take: 20 });
    expect(neighborsArgs({ skip: 40, take: 20 }, ['youth'])).toEqual({ skip: 40, take: 20, meets: ['youth'] });
    expect(neighborsArgs({ skip: 0 }, [])).toEqual({ take: 20 });
  });

  it('makes the map link', () => {
    expect(mapUrl('1 A St, Town')).toBe('https://www.google.com/maps/place/1+A+St,+Town');
  });

  const load = async (response: Response) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    return createNeighborsStore('7', 'me', () => null).load({ take: 20 });
  };

  it('rejects with the server’s detail, or its own words', async () => {
    await expect(load(reply({ detail: 'No valid coordinates' }, 404))).rejects.toThrow('No valid coordinates');
    await expect(load(reply('oops', 500, 'text/plain'))).rejects.toThrow(NEIGHBORS_ERROR);
    // The route guard refuses with a 200 sentence.
    await expect(load(reply('Is menu.url_name correct?', 200, 'text/html'))).rejects.toThrow(NEIGHBORS_ERROR);
  });
});

describe('NearestNeighbors.vue', () => {
  let fetch: ReturnType<typeof vi.fn>;
  let wrapper: VueWrapper<any>;

  const urls = () => fetch.mock.calls.map(([url]) => decodeURIComponent(url));
  const grid = () => document.getElementById('nearest-neighbors-grid');

  beforeEach(() => {
    fx.off = true;
    // happy-dom lays nothing out; infinite scrolling needs no more than the first page here.
    fetch = vi.fn().mockImplementation(async () => reply(NEIGHBORS));
    vi.stubGlobal('fetch', fetch);
    wrapper = mount(NearestNeighbors, { props: { availableMeets: MEETS }, attachTo: document.body });
  });

  afterEach(() => {
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('does nothing without a place', async () => {
    wrapper.vm.open('', 'nowhere', 'me');
    await wrapper.vm.$nextTick();
    expect(document.body.querySelector('.dx-popup-content')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('opens a titled popup and fills the grid for the place', async () => {
    wrapper.vm.open('7', '1 A St', 'me');
    await vi.waitFor(() => expect(grid()?.textContent).toContain('0.1 miles'), { timeout: 4000 });
    expect(document.body.querySelector('.dx-popup-title')!.textContent).toContain('Nearest Neighbors for 1 A St');
    expect(document.body.querySelector('.nearest-neighbors-popup-wrapper[data-testid="nearest-neighbors-popup"]')).toBeTruthy();
    expect(urls()[0]).toBe('/whereabouts/api/nearest_neighbors_for/7/?take=20');
    expect(fetch.mock.calls[0][1].headers['X-Target-Attendee-Id']).toBe('me');
    expect(document.getElementById('nearest-neighbors-meets')).toBeTruthy();

    const link = grid()!.querySelector<HTMLAnchorElement>('a[href="/persons/attendee/a1"]')!;
    expect(link.textContent).toBe('Ann');
    expect(link.target).toBe('_blank');
    expect(grid()!.querySelector('a[href="https://www.google.com/maps/place/1+A+St,+Town"]')!.textContent).toBe('Home');
    expect(grid()!.textContent).toContain('The <b> folk');
  });

  it('asks again with the chosen activities, and forgets them on the next open', async () => {
    wrapper.vm.open('7', '1 A St', 'me');
    await vi.waitFor(() => expect(grid()?.textContent).toContain('miles'), { timeout: 4000 });
    (dxTagBox.getInstance(document.getElementById('nearest-neighbors-meets')!) as any).option('value', ['youth']);
    await vi.waitFor(() => expect(urls().at(-1)).toContain('meets[]=youth'), { timeout: 4000 });

    wrapper.vm.close();
    await vi.waitFor(() => expect(grid()).toBeNull());
    expect(wrapper.emitted('hidden')).toHaveLength(1);

    fetch.mockClear();
    wrapper.vm.open('8', '2 B St', 'me');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 4000 });
    expect(urls()[0]).toBe('/whereabouts/api/nearest_neighbors_for/8/?take=20');
    expect(dxDataGrid.getInstance(grid()!)).toBeTruthy();
    expect(document.body.querySelectorAll('#nearest-neighbors-grid')).toHaveLength(1);
  });

  it('has no activity box without activities', async () => {
    await wrapper.setProps({ availableMeets: [] });
    wrapper.vm.open('7', '1 A St', 'me');
    await vi.waitFor(() => expect(grid()).toBeTruthy());
    expect(document.getElementById('nearest-neighbors-meets')).toBeNull();
  });
});
