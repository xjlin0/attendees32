import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useMeetCells } from './useMeetCells';
import type { AttendeeRow, Meet } from '../types';

const notify = vi.hoisted(() => vi.fn());
vi.mock('devextreme/ui/notify', () => ({ default: notify }));
const toasts = () => notify.mock.calls.map(([options, type]) => [options.message, type]);

const meet = { slug: 'member', display_name: 'Member', major_character: 22, audience_editable: true, infos__preview_url: null, infos__active_category: 6 } as Meet;
const newRow = (): AttendeeRow => ({ id: 'a1', deathday: null, infos: { names: { original: 'Ann Lee' } }, attendingmeets: [] });
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('useMeetCells', () => {
  let fetch: ReturnType<typeof vi.fn>;
  let row: AttendeeRow;
  const setBusy = vi.fn();

  const make = () =>
    useMeetCells({
      categories: { scheduled: 1, paused: 27 },
      defaultAttendingmeetsEndpoint: '/default/',
      attendingmeetsUrl: '/am/',
      findRow: () => row,
      findMeet: () => meet,
      setBusy,
    });

  const checkbox = () => {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = 'member';
    box.dataset.attendeeId = 'a1';
    box.checked = true; // the click has already flipped it
    return box;
  };

  beforeEach(() => {
    row = newRow();
    notify.mockClear();
    fetch = vi.fn().mockImplementation(async () => reply({ meet__display_name: 'Member', id: 5, category: 6 }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks first, and puts the box back on "cancel"', async () => {
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
    const box = checkbox();
    await make().joinOrLeave(box);
    expect(window.confirm).toHaveBeenCalledWith('Are you sure to let Ann Lee join the activity?');
    expect(box.checked).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('joins with a form-encoded PUT for that attendee, and keeps the result only for the rows on screen', async () => {
    const cells = make();
    await cells.joinOrLeave(checkbox());
    const [url, init] = fetch.mock.calls[0];
    expect([url, init.method, String(init.body)]).toEqual(['/default/', 'PUT', 'meet=member&action=join']);
    expect(init.headers['X-Target-Attendee-Id']).toBe('a1');
    expect(cells.cellFor(row, meet)).toMatchObject({ checked: true, text: ' Member', id: 5 });
    expect(cells.cellFor(newRow(), meet)).toEqual({ checked: false, text: ' -' });
    expect(cells.isPending(row, meet)).toBe(false);
    expect(setBusy.mock.calls.slice(-2)).toEqual([[true], [false]]);
    expect(toasts()).toEqual([['Ann Lee join Member successfully.', 'success']]);
  });

  it('puts the box back when the server refuses', async () => {
    fetch.mockResolvedValueOnce(reply({ error: 'no character' }, 400));
    const cells = make();
    const box = checkbox();
    await cells.joinOrLeave(box);
    expect(box.checked).toBe(false);
    expect(cells.cellFor(row, meet).checked).toBe(false);
    expect(toasts()).toEqual([['Ann Lee join meet failed: no character', 'error']]);
  });

  it('does not count a login page, answered with 200, as done', async () => {
    const page = () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } });
    fetch.mockImplementation(async () => page());
    const cells = make();
    const box = checkbox();
    await cells.joinOrLeave(box);
    expect(box.checked).toBe(false);
    expect(cells.cellFor(row, meet)).toEqual({ checked: false, text: ' -' });

    row.attendingmeets = [{ attendingmeet_id: 5, meet_slug: 'member', attendingmeet_category: 6, attendingmeet_note: null }];
    vi.stubGlobal('prompt', vi.fn().mockReturnValue(''));
    await cells.pauseOrResume(row, meet);
    expect(cells.cellFor(row, meet)).toMatchObject({ category: 6, background: 'Red' });
    expect(toasts()).toEqual([
      ['Ann Lee join meet failed: unexpected response from the server', 'error'],
      ['Updating Ann Lee attendingmeet failed with error: Error: unexpected response from the server', 'error'],
    ]);
  });

  it('pauses with the note from the prompt, and does nothing when it is cancelled', async () => {
    row.attendingmeets = [{ attendingmeet_id: 5, meet_slug: 'member', attendingmeet_category: 6, attendingmeet_note: 'alto' }];
    const cells = make();

    vi.stubGlobal('prompt', vi.fn().mockReturnValue(null));
    await cells.pauseOrResume(row, meet);
    expect(window.prompt).toHaveBeenCalledWith('Pause/Resume the activity for Ann Lee ? Add optional note:', 'alto');
    expect(fetch).not.toHaveBeenCalled();
    expect(cells.cellFor(row, meet).background).toBeUndefined();

    vi.stubGlobal('prompt', vi.fn().mockReturnValue('trip'));
    fetch.mockResolvedValueOnce(reply({ category: 27, infos: { note: 'trip' } }));
    await cells.pauseOrResume(row, meet);
    const [url, init] = fetch.mock.calls[0];
    expect([url, init.method, init.body]).toEqual(['/am/5/', 'PATCH', '{"category":27,"infos":{"note":"trip"}}']);
    expect(cells.cellFor(row, meet)).toMatchObject({ category: 27, previousCategory: 6, cssClass: 'text-decoration-line-through' });
    expect(toasts()).toEqual([['Member is PAUSED for Ann Lee trip', 'success']]);
  });

  it('marks the cell red when pausing fails', async () => {
    row.attendingmeets = [{ attendingmeet_id: 5, meet_slug: 'member', attendingmeet_category: 6, attendingmeet_note: null }];
    vi.stubGlobal('prompt', vi.fn().mockReturnValue(''));
    fetch.mockResolvedValueOnce(reply({ detail: 'no' }, 403));
    const cells = make();
    await cells.pauseOrResume(row, meet);
    expect(cells.cellFor(row, meet)).toMatchObject({ category: 6, background: 'Red' });
    expect(toasts()).toEqual([['Updating Ann Lee attendingmeet failed with 403 error: {"detail":"no"}', 'error']]);
  });
});
