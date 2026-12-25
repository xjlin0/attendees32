import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { countMessage, listen, nextCategory, patchMember, runWhenReportExists } from './report';

const page = `
  <input name="csrfmiddlewaretoken" value="token">
  <div class="attendingmeet-report-container">
    <div class="family-name">Chen</div>
    <div class="member" id="7" title="old note" data-attendee-id="a1" data-category="1"><span class="count"></span> Grace</div>
    <div class="member paused" id="8" data-attendee-id="a2" data-category="27" data-previous-category="1"><span class="count"></span></div>
  </div>`;

const member = (id: string) => document.getElementById(id)!;
const respond = (result: unknown) =>
  vi.fn().mockResolvedValue({ json: () => Promise.resolve(result) } as unknown as Response);

beforeAll(() => {
  document.body.dataset.url = '/api/attendingmeet/';
});
beforeEach(() => {
  document.body.innerHTML = page;
  vi.stubGlobal('alert', vi.fn());
  vi.stubGlobal('prompt', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('nextCategory', () => {
  it('pauses, unpauses to the previous category, and keeps it for a note', () => {
    expect(nextCategory('1')).toBe('27');
    expect(nextCategory('27', '1')).toBe('1');
    expect(nextCategory('1', undefined, true)).toBe('1');
  });
});

describe('countMessage', () => {
  it('counts families, members and the paused', () => {
    expect(countMessage()).toBe(
      'Total: 2 live attendees in 1 families, including 1 paused attendees and 1 active attendees.',
    );
  });
});

describe('patchMember', () => {
  it('pauses a member with the request the endpoint expects', async () => {
    const fetch = respond({ category: 27, infos: {} });
    vi.stubGlobal('fetch', fetch);
    await patchMember(member('7'), '/api/attendingmeet/', false);
    expect(fetch).toHaveBeenCalledWith('/api/attendingmeet/7/', {
      method: 'PATCH',
      body: '{"category":"27"}',
      headers: { 'Content-Type': 'application/json', 'X-Target-Attendee-Id': 'a1', 'X-CSRFToken': 'token' },
    });
    expect(member('7').classList.contains('paused')).toBe(true);
    expect(member('7').dataset.previousCategory).toBe('1');
    expect(member('7').title).toBe('');
    expect(member('7').querySelector<HTMLElement>('span')!.style.display.toLowerCase()).toBe('none');
  });

  it('sends the note typed at the prompt', async () => {
    const fetch = respond({ category: 1, infos: { note: 'away' } });
    vi.stubGlobal('fetch', fetch);
    vi.mocked(window.prompt).mockReturnValue('away');
    await patchMember(member('7'), '/api/attendingmeet/', true);
    expect(window.prompt).toHaveBeenCalledWith('Please enter the participation note, click cancel to abort.', 'old note');
    expect(fetch.mock.calls[0][1].body).toBe('{"category":"1","infos":{"note":"away"}}');
    expect(member('7').title).toBe('away');
  });

  it('does nothing when the prompt is cancelled or the target is not a member', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.mocked(window.prompt).mockReturnValue(null);
    await patchMember(member('7'), '/api/attendingmeet/', true);
    await patchMember(document.querySelector('div.family-name'), '/api/attendingmeet/', false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('alerts and turns the member red when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await patchMember(member('7'), '/api/attendingmeet/', false);
    expect(window.alert).toHaveBeenCalledWith('Updating AttendingMeet 7 error: ');
    expect(member('7').style.backgroundColor.toLowerCase()).toBe('red');
  });
});

describe('listening', () => {
  it('pauses on a single click and only edits the note on a double click', async () => {
    vi.useFakeTimers();
    const fetch = respond({ category: 27 });
    vi.stubGlobal('fetch', fetch);
    vi.mocked(window.prompt).mockReturnValue(null);
    const body = document.createElement('div');
    body.dataset.url = '/api/attendingmeet/';
    body.innerHTML = page;
    document.body.replaceChildren(body);
    listen(body);
    // happy-dom ignores `detail` in the event's init.
    const click = (detail: number) => {
      const event = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(event, 'detail', { value: detail });
      member('7').dispatchEvent(event);
    };

    click(1);
    click(2);
    member('7').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(500);
    expect(window.prompt).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();

    click(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('waits for the report, then announces the counts', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    runWhenReportExists();
    await vi.advanceTimersByTimeAsync(300);
    expect(window.alert).not.toHaveBeenCalled();
    document.body.innerHTML = page;
    await vi.advanceTimersByTimeAsync(600);
    expect(window.alert).toHaveBeenCalledWith(countMessage());
  });
});
