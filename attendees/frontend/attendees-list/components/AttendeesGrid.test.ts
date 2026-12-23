import { describe, it, expect, vi, afterEach } from 'vitest';
import { defineComponent, h, shallowRef } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';
import AttendeesGrid from './AttendeesGrid.vue';
import type { Meet } from '../types';

// A grid that loads one page from its store and renders every activity cell of it.
const reload = vi.hoisted(() => ({ run: async () => {} }));
vi.mock('devextreme-vue/data-grid', () => ({
  DxDataGrid: defineComponent({
    props: ['columns', 'dataSource'],
    setup(props: any, { slots, expose }) {
      const rows = shallowRef<any[]>([]); // the grid hands cells the loaded objects themselves
      reload.run = async () => {
        const loaded: any = await props.dataSource.load({});
        rows.value = loaded.data;
      };
      expose({ instance: { refresh: () => {} } });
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

describe('AttendeesGrid', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves a new activity column empty until the rows for it have arrived', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => reply()));
    const wrapper = mount(AttendeesGrid, {
      props: {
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
      },
    });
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
