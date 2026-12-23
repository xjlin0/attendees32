import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  DEFAULT_MEET_HELP, NO_SCHEDULE_HELP, addMeetRules, allSlugs, assembliesOf, blankEmptyCell, finishAfter, fromIsValid,
  initialFrom, initialTill, meetHelpText, newAttendeeHref, newRow, peopleToMerge, queryDate,
  setAssemblyValue, setMeetValue, tillIsValid,
} from './logic';
import { get, timeout, withLoadOptions, write } from './api';

const NOW = new Date('2026-03-04T05:06:07.890Z');
const GROUPS = [
  {
    key: 'Youth',
    items: [
      {
        id: 100, slug: 'youth', display_name: 'Youth Group', assembly: 20, major_character: 7,
        start: '2020-05-12T00:00:00Z', finish: '2099-05-12T00:00:00Z',
        schedule_rules: [{ rule: 'Weekly', start: '2020-02-09T17:15:00Z', end: '2020-02-09T20:40:00Z', location: 'F207' }],
        infos: { default_attendingmeet_in_weeks: 26 },
      },
    ],
  },
  { key: 'Worship', items: [{ id: 3, slug: 'choir', display_name: 'Choir', assembly: 2, major_character: null, infos: {} }] },
];
const RULES = addMeetRules({}, GROUPS);

afterEach(() => vi.unstubAllGlobals());

describe('filter dates', () => {
  it('are sent to the minute, and a cleared box sends an empty value', () => {
    expect(queryDate(NOW)).toBe('2026-03-04T05:06:00.000Z');
    expect(queryDate(null)).toBeNull();
  });

  it('start from what was stored, else an hour ago and a month ahead', () => {
    expect(initialFrom(null, NOW).toISOString()).toBe('2026-03-04T04:06:07.890Z');
    expect(initialTill(undefined, NOW).getMonth()).toBe(3);
    expect(initialFrom('2015-01-01T10:11:12.000Z', NOW).toISOString()).toBe('2015-01-01T10:11:12.000Z');
    expect(initialTill('2028-01-01T10:11:12.000Z', NOW).toISOString()).toBe('2028-01-01T10:11:12.000Z');
  });

  it('need Till after From only when both are set', () => {
    const later = new Date('2026-03-05T00:00:00Z');
    expect(fromIsValid(NOW, later)).toBe(true);
    expect(tillIsValid(later, NOW)).toBe(true);
    expect(fromIsValid(later, NOW)).toBe(false);
    expect(tillIsValid(NOW, later)).toBe(false);
    expect(fromIsValid(NOW, NOW)).toBe(false);
    expect(fromIsValid(NOW, null)).toBe(true);
    expect(tillIsValid(null, NOW)).toBe(true);
  });
});

describe('meets', () => {
  it('lists every slug of a grouped box', () => {
    expect(allSlugs(GROUPS)).toEqual(['youth', 'choir']);
    expect(allSlugs([{ slug: 'alone' }])).toEqual(['alone']);
  });

  it('accumulates what each load tells about a meet', () => {
    const more = addMeetRules(RULES, [{ items: [{ id: 9, slug: 'late', assembly: 2 }] }]);
    expect(Object.keys(more)).toEqual(['youth', 'choir', 'late']);
    expect(Object.keys(RULES)).toEqual(['youth', 'choir']);
    expect(RULES.youth).toMatchObject({ id: 100, assembly: 20, character: 7, name: 'Youth Group', defaultTillInWeeks: 26 });
  });

  it('narrows characters by the assemblies of the known chosen meets', () => {
    expect(assembliesOf(['youth', 'choir', 'youth', 'unknown'], RULES)).toEqual([20, 2]);
    expect(assembliesOf([], RULES)).toEqual([]);
  });

  it('shows the schedules of exactly one chosen meet', () => {
    expect(meetHelpText([], RULES)).toBe(DEFAULT_MEET_HELP);
    expect(meetHelpText(['youth', 'choir'], RULES)).toBe(DEFAULT_MEET_HELP);
    expect(meetHelpText(['choir'], RULES)).toBe(NO_SCHEDULE_HELP);
    const text = meetHelpText(['youth'], RULES, 'en-US');
    expect(text).toMatch(/^Weekly Sunday.* ~ Sunday.*@F207 from .* 2020 to .* 2099$/);
  });

  it('links "+ Attendee" to the meet only when one is chosen', () => {
    expect(newAttendeeHref(['youth'], RULES)).toBe('/persons/attendee/new?familyName=without&joinMeetId=100&joinMeetName=Youth+Group');
    expect(newAttendeeHref([], RULES)).toBe('/persons/attendee/new?familyName=without');
    expect(newAttendeeHref(['youth', 'choir'], RULES)).toBe('/persons/attendee/new?familyName=without');
  });
});

describe('the enrollment editor', () => {
  it('keeps the legacy finish arithmetic', () => {
    const expected = new Date(NOW);
    expected.setDate(NOW.getDate() * 7 + 26);
    expect(finishAfter(26, NOW)).toEqual(expected);
  });

  it('starts a row from the one chosen meet', () => {
    expect(newRow({}, ['youth'], RULES, NOW)).toEqual({
      start: NOW, category: 1, meet__assembly: 20, assembly: 20, meet: 100, character: 7, finish: finishAfter(26, NOW),
    });
    expect(newRow({}, ['youth', 'choir'], RULES, NOW)).toEqual({ start: NOW, category: 1 });
    expect(newRow({}, ['choir'], RULES, NOW)).toEqual({ start: NOW, category: 1, meet__assembly: 2, assembly: 2, meet: 3 });
  });

  it('fills only the blanks when a meet is chosen', () => {
    const blank: Record<string, any> = {};
    setMeetValue({ 100: [7, 26] }, blank, 100, {});
    expect(blank).toMatchObject({ meet: 100, team: null, character: 7 });
    expect(blank.finish).toBeInstanceOf(Date);

    const filled: Record<string, any> = {};
    setMeetValue({ 100: [7, 26] }, filled, 100, { character: 5, finish: '2030-01-01' });
    expect(filled).toEqual({ meet: 100, team: null });
  });

  it('empties what belonged to another assembly', () => {
    const data: Record<string, any> = {};
    setAssemblyValue(data, 2);
    expect(data).toEqual({ assembly: 2, meet__assembly: 2, meet: null, character: null, team: null });
  });

  it('merges only two rows of two people', () => {
    expect(peopleToMerge([{ attendee_id: 'a' }, { attendee_id: 'b' }])).toEqual(['a', 'b']);
    expect(peopleToMerge([{ attendee_id: 'a' }, { attendee_id: 'a' }])).toBeNull();
    expect(peopleToMerge([{ attendee_id: 'a' }])).toBeNull();
    expect(peopleToMerge([{ attendee_id: 'a' }, { attendee_id: 'b' }, { attendee_id: 'b' }])).toBeNull();
  });
});

describe('requests', () => {
  const stub = (body: unknown, status = 200) => {
    const fetched = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetched);
    return fetched;
  };

  it('sends the load options as JSON and leaves the empty ones out', () => {
    expect(withLoadOptions({ take: 1 }, { skip: 0, take: 20, sort: [], group: [{ selector: 'meet__assembly' }], filter: null })).toEqual({
      take: '20', skip: '0', group: '[{"selector":"meet__assembly"}]',
    });
    expect(withLoadOptions({}, { searchValue: 'x', groupSummary: [1] }, ['groupSummary'])).toEqual({ groupSummary: '[1]' });
  });

  it('writes the query as jQuery did', async () => {
    const fetched = stub({});
    await get('/api/', { assemblies: [1, 2], start: null, searchExpr: undefined });
    expect(decodeURIComponent((fetched.mock.calls[0] as any)[0])).toBe('/api/?assemblies[]=1&assemblies[]=2&start=');
  });

  it('reports a refused write by its status text', async () => {
    stub({ detail: 'no' }, 400);
    await expect(write('/api/1/', { method: 'PATCH', json: {} })).rejects.toThrow('Bad Request');
  });
});

describe('the Excel file', () => {
  it('leaves the cell of an empty value empty, and keeps every other value', () => {
    const values = ['', 'Youth', 0, null];
    const cells = values.map((value) => ({ value: value as unknown }));
    cells.forEach((excelCell) => blankEmptyCell({ excelCell }));
    expect(cells.map((cell) => cell.value)).toEqual([null, 'Youth', 0, null]);
  });
});

describe('request timeout', () => {
  it('aborts the request once the time is up, without AbortSignal.timeout', () => {
    vi.useFakeTimers();
    const { signal } = timeout(5000);
    vi.advanceTimersByTime(4999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
    vi.useRealTimers();
  });
});
