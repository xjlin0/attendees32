import { afterEach, describe, expect, it, vi } from 'vitest';
import { toParams } from './http';
import { markAllDay, occurrenceParams, occurrenceStore, paintAppointment, watchViewSwitcher } from './occurrences';

const scheduler = {
  getStartViewDate: () => new Date('2026-03-01T08:00:00Z'),
  getEndViewDate: () => new Date('2026-03-01T23:00:00Z'),
};

const query = (params: Record<string, any>) => decodeURIComponent(toParams(params).toString());

describe('occurrenceParams', () => {
  it('asks for the period on screen', () => {
    expect(query(occurrenceParams(scheduler, {}, { calendar: 3 }))).toBe(
      'take=9999&start=2026-03-01T08:00:00.000Z&end=2026-03-01T23:00:00.000Z&calendar=3',
    );
  });

  it('sends empty dates while the scheduler is being created', () => {
    expect(query(occurrenceParams(null))).toBe('take=9999&start=&end=');
  });

  it('passes a search on only when there is something to search for', () => {
    const search = { searchValue: 'a', searchOperation: 'contains', searchExpr: 'name' };
    expect(query(occurrenceParams(null, search))).toContain('searchValue=a&searchOperation=contains&searchExpr=name');
    expect(query(occurrenceParams(null, { searchValue: null, searchOperation: 'contains' }))).not.toContain('search');
  });
});

describe('occurrenceStore', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads the listed occurrences, and one of them by its key', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      const body = url.includes('?') ? { data: [{ id: 7, description: 'allDay: Easter' }] } : { id: 7 };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    });
    const store = occurrenceStore('/occurrences/', () => ({ take: 9999 }));
    expect(await store.load()).toEqual([{ id: 7, description: 'allDay: Easter', allDay: true }]);
    expect(await store.byKey(7)).toEqual({ id: 7 });
    expect(urls).toEqual(['/occurrences/?take=9999', '/occurrences/7/']);
  });
});

describe('appointments', () => {
  it('marks full day events by their description', () => {
    const occurrences: any[] = [{ description: 'allDay: Easter' }, { description: 'Easter' }, { description: null }];
    expect(markAllDay(occurrences).map((o) => o.allDay)).toEqual([true, undefined, undefined]);
  });

  it('paints an appointment only when it has a colour', () => {
    const painted = { style: { backgroundColor: '' } };
    paintAppointment({ appointmentData: { color: '#ff0000' }, appointmentElement: painted });
    expect(painted.style.backgroundColor).toBe('#ff0000');
    const plain = { style: { backgroundColor: '' } };
    paintAppointment({ appointmentData: { color: null }, appointmentElement: plain });
    expect(plain.style.backgroundColor).toBe('');
  });
});

describe('watchViewSwitcher', () => {
  afterEach(() => vi.useRealTimers());

  it('follows the window width, once per burst of resizes', () => {
    vi.useFakeTimers();
    const option = vi.fn();
    const stop = watchViewSwitcher(() => ({ option }));
    window.innerWidth = 400;
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(250);
    expect(option.mock.calls).toEqual([['useDropDownViewSwitcher', true]]);
    stop();
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(250);
    expect(option).toHaveBeenCalledTimes(1);
  });
});
