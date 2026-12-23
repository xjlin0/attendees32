import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import fx from 'devextreme/animation/fx';
import AttendeeMerge from './AttendeeMerge.vue';

const toasts = vi.hoisted(() => [] as { message: string; type: string }[]);
vi.mock('devextreme/ui/notify', () => ({
  default: (options: { message: string }, type: string) => toasts.push({ message: options.message, type }),
}));

const API = '/persons/api/datagrid_data_attendee/';
const PREVIEW = {
  primary: { id: 'old', name: 'Ann Older' },
  duplicate: { id: 'new', name: 'Ann Newer' },
  details: {
    actual_birthday: { primary: '2011-01-01', duplicate: '2011-02-03' },
    division: { primary: 1, duplicate: 1 },
  },
  contacts: { phone1: { value: '+15105550199', from: 'duplicate' } },
  moves: { enrollments: 1, attendances: 0, memberships: 0, addresses: 0, notes: 0, statuses: 0, registrations: 0 },
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let failing: Record<string, unknown>;
let fetch: ReturnType<typeof vi.fn>;
let wrapper: VueWrapper<any>;

const calls = () => fetch.mock.calls.map(([url, init]) => `${init.method} ${url}`);
const popupText = () => document.body.querySelector('.dx-popup-content')?.textContent?.replace(/\s+/g, ' ') || '';
const bottomButton = (text: string) =>
  Array.from(document.body.querySelectorAll<HTMLElement>('.dx-popup-bottom .dx-button'))
    .find((each) => each.textContent?.trim() === text)!;
const click = (element: Element) => (element as HTMLElement).click();
const titles = () => Array.from(document.body.querySelectorAll('.dx-popup-title'), (t) => t.textContent?.trim());

beforeEach(() => {
  fx.off = true;
  failing = {};
  toasts.length = 0;
  fetch = vi.fn().mockImplementation(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url.split('?')[0]}`;
    if (failing[key]) return reply(failing[key], 400);
    if (url.startsWith(`${API}merge_preview/`)) return reply(PREVIEW);
    if (url.startsWith('/whereabouts/api/user_divisions/')) return reply({ data: [{ id: 1, display_name: 'Youth' }] });
    if (url.startsWith(`${API}?`)) {
      return reply({ data: [
        { id: 'me', first_name: 'Ann', infos: { names: { original: 'Ann Me' } } },
        { id: 'twin', first_name: 'Ann', infos: { names: { original: 'Ann Twin' } } },
      ] });
    }
    return reply({ infos: {} });
  });
  vi.stubGlobal('fetch', fetch);
  wrapper = mount(AttendeeMerge, { attachTo: document.body });
});

afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('AttendeeMerge.vue', () => {
  const me = { id: 'me', first_name: 'Ann', last_name: 'Me', infos: { names: { original: 'Ann Me' } } };

  it('searches on opening, leaves the record itself out, and goes on to the merge screen', async () => {
    wrapper.vm.pick(me);
    await vi.waitFor(() => expect(document.body.querySelectorAll('.dx-list-item')).toHaveLength(1));
    expect(titles()).toContain('Which record is the same person as Ann Me?');
    expect(calls()[0]).toBe(`GET ${API}?searchValue=Ann&take=10`);
    expect(document.body.querySelector<HTMLInputElement>('.dx-popup-content input.dx-texteditor-input')!.value).toBe('Ann');

    click(document.body.querySelector('.dx-list-item')!);
    await vi.waitFor(() => expect(titles()).toEqual(['Merge into one record']));
    expect(calls()).toContain(`GET ${API}merge_preview/?a=me&b=twin`);
    expect(popupText()).toContain('Contacts from both');
    expect(popupText()).toContain('+15105550199');
    expect(popupText()).toContain('Youth');
  });

  it('merges with the picks, closes and says which record remains', async () => {
    await wrapper.vm.confirm('old', 'new');
    await vi.waitFor(() => expect(bottomButton('Merge')).toBeTruthy());
    const radio = (value: string) =>
      document.body.querySelector<HTMLInputElement>(`input[type="radio"][name="actual_birthday"][value="${value}"]`)!;
    expect(radio('primary').checked).toBe(true);
    radio('duplicate').click();
    fetch.mockClear();

    click(bottomButton('Merge'));
    await vi.waitFor(() => expect(wrapper.emitted('merged')).toEqual([['old']]));
    expect(calls()).toEqual([`POST ${API}new/merge/`, `GET ${API}old/`, `PATCH ${API}old/`]);
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ actual_birthday: '2011-02-03' });
    await vi.waitFor(() => expect(document.body.querySelector('.dx-popup-content')).toBeNull());
  });

  it('keeps the screen open and shows the reason when the merge is refused', async () => {
    failing[`POST ${API}new/merge/`] = { detail: 'Both attendees have a login; remove one first.' };
    await wrapper.vm.confirm('old', 'new');
    await vi.waitFor(() => expect(bottomButton('Merge')).toBeTruthy());
    click(bottomButton('Merge'));
    await vi.waitFor(() => expect(toasts).toEqual([{ message: 'Both attendees have a login; remove one first.', type: 'error' }]));
    expect(wrapper.emitted('merged')).toBeUndefined();
    expect(bottomButton('Merge').classList.contains('dx-state-disabled')).toBe(false);
    expect(popupText()).toContain('This is what it will keep');
  });

  it('says why the two records cannot be read', async () => {
    failing[`GET ${API}merge_preview/`] = {};
    await wrapper.vm.confirm('old', 'new');
    expect(toasts).toEqual([{ message: 'Could not read the two records.', type: 'error' }]);
    expect(document.body.querySelector('.dx-popup-content')).toBeNull();
  });

  it('undoes a merge once confirmed', async () => {
    wrapper.vm.undo('gone');
    await vi.waitFor(() => expect(bottomButton('Undo merge')).toBeTruthy());
    expect(popupText()).toContain('This can be done once.');
    expect(calls()).toEqual([]);
    click(bottomButton('Undo merge'));
    await vi.waitFor(() => expect(wrapper.emitted('unmerged')).toEqual([['gone']]));
    expect(calls()).toEqual([`POST ${API}gone/unmerge/`]);
  });

  it('cancel writes nothing', async () => {
    wrapper.vm.undo('gone');
    await vi.waitFor(() => expect(bottomButton('Cancel')).toBeTruthy());
    click(bottomButton('Cancel'));
    await vi.waitFor(() => expect(document.body.querySelector('.dx-popup-content')).toBeNull());
    expect(calls()).toEqual([]);
  });

  it('lists a copy of the page’s merges, whose Undo buttons open the undo screen once', async () => {
    const source = document.createElement('div');
    source.innerHTML = '<div class="attendee-merge-entry"><button class="attendee-unmerge-button" data-duplicate-id="d1">Undo merge</button></div>';
    document.body.append(source);
    const outside = vi.fn();
    document.body.addEventListener('click', outside);

    wrapper.vm.openList(source);
    await vi.waitFor(() => expect(document.body.querySelector('.dx-popup-content .attendee-merge-entry')).toBeTruthy());
    expect(source.querySelector('.attendee-merge-entry')).toBeTruthy();
    click(document.body.querySelector('.dx-popup-content button.attendee-unmerge-button')!);
    await vi.waitFor(() => expect(titles()).toContain('Undo this merge?'));
    expect(outside).not.toHaveBeenCalled();
    document.body.removeEventListener('click', outside);
  });
});
