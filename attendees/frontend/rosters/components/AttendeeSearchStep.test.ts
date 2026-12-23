import { describe, it, expect, afterEach, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AttendeeSearchStep from './AttendeeSearchStep.vue';

describe('AttendeeSearchStep.vue component', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('drops the answer of a search which was reset before it arrived', async () => {
    let answer: (value: unknown) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = resolve; })));
    const wrapper = mount(AttendeeSearchStep, { props: { selectedMeetSlug: 'old-meet', endpoints: {} as any } });

    const input = wrapper.find('input.omni-search-box');
    await input.setValue('Lee');
    await input.trigger('keydown.enter');
    (wrapper.vm as any).resetSearch();
    answer({ ok: true, json: async () => [{ id: 'a', name: 'Stale Lee' }] });
    await flushPromises();

    expect(wrapper.text()).toContain('Please search for attendee first');
    expect(wrapper.text()).not.toContain('Stale Lee');
  });
});
