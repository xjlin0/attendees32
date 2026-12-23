import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h, shallowRef } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import AttendeesGrid from './AttendeesGrid.vue';
import type { Meet } from '../types';

// A grid that loads one page from its store and renders every activity cell of it.
const reload = vi.hoisted(() => ({ run: async () => {} }));
// What the component asks of the grid's instance.
const grid = vi.hoisted(() => ({
  search: '',
  calls: [] as unknown[][],
  option(name: string, value?: string) {
    if (value === undefined) return grid.search;
    grid.search = value;
    grid.calls.push([name, value]);
  },
  clearSorting: () => grid.calls.push(['clearSorting']),
  refresh: () => grid.calls.push(['refresh']),
  beginUpdate: () => {},
  endUpdate: () => {},
  pageSize: () => 25,
  pageIndex: () => 2,
  getSelectedRowKeys: () => ['a1'],
  state: (value: unknown) => grid.calls.push(['state', value]),
}));
vi.mock('devextreme-vue/data-grid', () => ({
  DxDataGrid: defineComponent({
    name: 'DxDataGrid',
    props: ['columns', 'dataSource', 'onToolbarPreparing'],
    setup(props: any, { slots, expose }) {
      const rows = shallowRef<any[]>([]); // the grid hands cells the loaded objects themselves
      reload.run = async () => {
        const loaded: any = await props.dataSource.load({});
        rows.value = loaded.data;
      };
      expose({ instance: grid });
      return () =>
        h(
          'div',
          rows.value.flatMap((row) =>
            props.columns
              .filter((column: any) => column.cellTemplate === 'meetCell')
              .map((column: any) => slots.meetCell!({ data: { data: row, column } })),
          ),
        );
    },
  }),
}));

const meet = (id: number) => ({ id, slug: `meet_${id}`, display_name: `Meet ${id}`, major_character: 1, audience_editable: true }) as Meet;
const meets = [meet(8), meet(9)];
const reply = () =>
  new Response(JSON.stringify({ data: [{ id: 'a1', deathday: null, infos: { names: { original: 'Ann' } }, attendingmeets: [] }] }), {
    headers: { 'content-type': 'application/json' },
  });

// DevExtreme polls for its stylesheet for 15 s, past the end of jsdom; this marker tells it the theme is in.
vi.hoisted(() => {
  const style = document.createElement('style');
  style.textContent = '.dx-theme-marker { font-family: "dx.generic.light"; }';
  document.head.appendChild(style);
});

const props = {
  attendeesEndpoint: '/a/',
  divisionsEndpoint: '/d/',
  defaultAttendingmeetsEndpoint: '/default/',
  attendingmeetsUrl: '/am/',
  attendeeUrn: '/attendee/',
  familyAttendancesUrn: '/family/',
  seeAllAttendees: false,
  categories: { scheduled: 1, paused: 27 },
  meets,
  shownMeets: [meets[0]],
  meetIds: [8],
};

describe('AttendeesGrid', () => {
  beforeEach(() => {
    grid.search = '';
    grid.calls.length = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ends a search when the activities change, and only reloads when there is none', async () => {
    const wrapper = mount(AttendeesGrid, { props });

    await wrapper.setProps({ shownMeets: meets, meetIds: [8, 9] });
    expect(grid.calls).toEqual([['refresh']]);

    grid.calls.length = 0;
    grid.search = 'ann';
    await wrapper.setProps({ shownMeets: [meets[1]], meetIds: [9] });
    expect(grid.calls).toEqual([['searchPanel.text', ''], ['clearSorting'], ['refresh']]);
    wrapper.unmount();
  });

  it('keeps the page, page size and selected rows through a reset', () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    const wrapper = mount(AttendeesGrid, { props });
    const toolbar = { items: [] as any[] };
    wrapper.findComponent({ name: 'DxDataGrid' }).props('onToolbarPreparing')({ toolbarOptions: toolbar });

    toolbar.items[0].options.onClick();

    expect(grid.calls).toEqual([['state', { pageSize: 25, pageIndex: 2, selectedRowKeys: ['a1'] }]]);
    expect(wrapper.emitted('reset')).toHaveLength(1);
    wrapper.unmount();
  });

  it('leaves a new activity column empty until the rows for it have arrived', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => reply()));
    const wrapper = mount(AttendeesGrid, { props });
    const boxes = () => wrapper.findAll('input[type="checkbox"]').map((box) => box.attributes('value'));

    await reload.run();
    await flushPromises();
    expect(boxes()).toEqual(['meet_8']);

    await wrapper.setProps({ shownMeets: meets, meetIds: [8, 9] });
    expect(boxes()).toEqual(['meet_8']);

    await reload.run();
    await flushPromises();
    expect(boxes()).toEqual(['meet_8', 'meet_9']);
    wrapper.unmount();
  });
});
