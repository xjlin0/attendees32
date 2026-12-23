import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildColumns, familiesOf, maybeBirthday, meetsByIds } from './columns';
import { contactsMatching, formatPhoneNumber, valuesByMatchingKeys } from './contacts';
import { customizeExcelCell } from './exportSheet';
import { initialMeetCell, joinedCell, leftCell, patchedCell, pauseNote, pausePayload } from './meetCell';
import { createAttendeesStore, LOAD_ERROR } from './composables/stores';
import type { AttendeeRow, Meet } from './types';

const categories = { scheduled: 1, paused: 27 };
const meet = (extra: Partial<Meet> = {}): Meet => ({
  id: 9,
  slug: 'member',
  display_name: 'Member',
  assembly_name: 'Congregation',
  major_character: 22,
  audience_editable: true,
  infos__preview_url: null,
  infos__active_category: 6,
  ...extra,
});
const row = (extra: Partial<AttendeeRow> = {}): AttendeeRow => ({
  id: 'a1',
  deathday: null,
  infos: { names: { original: 'Ann Lee' } },
  attendingmeets: [],
  ...extra,
});
const joined = (category = 6, note: string | null = null) =>
  row({ attendingmeets: [{ attendingmeet_id: 5, meet_slug: 'member', attendingmeet_category: category, attendingmeet_note: note }] });

describe('activity cells', () => {
  it('shows a dash, or crosses for the dead, without a participation', () => {
    expect(initialMeetCell(row(), meet(), categories)).toEqual({ checked: false, text: ' -' });
    expect(initialMeetCell(row({ deathday: '2020-01-01' }), meet(), categories).text).toBe(' ✞✞✞');
  });

  it('can be double-clicked when the participation has no preview', () => {
    expect(initialMeetCell(joined(), meet(), categories)).toEqual({
      checked: true,
      text: ' Member',
      id: 5,
      category: 6,
      role: 'button',
      title: 'Double click text to pause.',
    });
    expect(initialMeetCell(joined(6, 'alto'), meet(), categories).title).toBe('alto');
  });

  it('strikes a paused one through and remembers what to resume to', () => {
    const cell = initialMeetCell(joined(27, 'away'), meet(), categories);
    expect(cell.cssClass).toBe('text-decoration-line-through');
    expect(cell.previousCategory).toBe(6);
    expect(cell.title).toBe('Member is PAUSED for Ann Lee away. Double click to resume');
    expect(initialMeetCell(joined(27), meet({ infos__active_category: null }), categories).previousCategory).toBe(1);
  });

  it('opens the directory preview when the activity has one', () => {
    const cell = initialMeetCell(joined(), meet({ infos__preview_url: '/preview/' }), categories);
    expect(cell).toMatchObject({ previewUrl: '/preview/a1', title: 'click to see Ann Lee in directory preview.' });
    expect(cell.id).toBeUndefined();
  });

  it('follows a join and a leave', () => {
    const result = { meet__display_name: 'Member', id: 8, category: 6, infos__note: 'hi' };
    const after = joinedCell({ checked: false, text: ' -' }, result, 'a1', 'Ann Lee');
    expect(after).toMatchObject({ checked: true, text: ' Member', id: 8, category: 6, title: 'hi', role: 'button' });
    expect(after.previewUrl).toBeUndefined();
    const preview = joinedCell({ checked: false, text: ' -' }, { ...result, preview_url: '/p/' }, 'a1', 'Ann Lee');
    expect(preview).toMatchObject({ previewUrl: '/p/a1', title: 'click to see Ann Lee in directory preview.' });
    expect(preview.id).toBeUndefined();

    const left = leftCell(after);
    expect(left).toMatchObject({ checked: false, text: ' -' });
    expect([left.id, left.title, left.role, left.cssClass]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('pauses and resumes', () => {
    const active = initialMeetCell(joined(), meet(), categories);
    expect(pausePayload(active, 27, 'trip')).toEqual({ category: 27, infos: { note: 'trip' } });
    const paused = patchedCell(active, { category: 27, infos: { note: 'trip' } }, 'Ann Lee', 27);
    expect(paused.message).toBe('Member is PAUSED for Ann Lee trip');
    expect(paused.cell).toMatchObject({
      category: 27,
      previousCategory: 6,
      cssClass: 'text-decoration-line-through',
      title: paused.message,
    });

    expect(pausePayload(paused.cell, 27, '')).toEqual({ category: 6 });
    const resumed = patchedCell(paused.cell, { category: 6, infos: {} }, 'Ann Lee', 27);
    expect(resumed.message).toBe(' Member is resumed for Ann Lee');
    expect(resumed.cell.cssClass).toBeUndefined();
    expect(resumed.cell.title).toBe(paused.message);
  });

  it('offers whatever follows the name as the note', () => {
    expect(pauseNote(undefined, 'Ann Lee')).toBe('');
    expect(pauseNote('Member is PAUSED for Ann Lee trip', 'Ann Lee')).toBe('trip');
    expect(pauseNote('alto', 'Ann Lee')).toBe('alto');
  });
});

describe('contacts', () => {
  const contacts = { phone1: ' +15105550352 ', phone2: '', email1: 'a@b.org', Email2: null };

  it('picks by key, skipping empty ones', () => {
    expect(contactsMatching(contacts, /phone/i)).toEqual(['+15105550352']);
    expect(valuesByMatchingKeys(contacts, /email/i)).toEqual(['a@b.org']);
    expect(contactsMatching(undefined, /phone/i)).toEqual([]);
  });

  it.each([
    ['+15105550352', '+1(510)555-0352'],
    ['+861012345678', '+86(101)2345-678'],
    ['+86101234567', '+86(10)1234-567'],
    ['+886212345678', '+886(2)1234-5678'],
    ['+886912345678', '+886(912)345-678'],
    ['+88622345678', '+886(2)234-5678'],
    ['+85221234567', '+(852)2123-4567'],
    ['+6561234567', '+65()6123-4567'],
    ['+60123456789', '+60(12)345-6789'],
    ['+60812345678', '+60(8)1234-5678'],
    ['+441234567890', '+441234567890'],
    ['', ''],
  ])('formats %s', (raw, shown) => {
    expect(formatPhoneNumber(raw)).toBe(shown);
  });
});

describe('columns', () => {
  it('puts the chosen activities, in the order chosen, between division and the contact columns', () => {
    const meets = [meet({ id: 1, slug: 'choir' }), meet()];
    expect(meetsByIds(meets, [9, 404, 1]).map((m) => m.slug)).toEqual(['member', 'choir']);
    const fields = buildColumns(meetsByIds(meets, [9, 1]), {}).map((c) => c.name || c.dataField);
    expect(fields.slice(fields.indexOf('division'), fields.indexOf('visitor_since') + 1)).toEqual([
      'division',
      'member',
      'choir',
      'visitor_since',
    ]);
  });

  it('filters an activity on attending or not', () => {
    const column = buildColumns([meet()], {}).find((c) => c.dataField === 'member');
    // The grid's filter list only runs a function template; a slot name would be ignored.
    const [first] = column.headerFilter.dataSource;
    const label = first.template(first);
    expect([label.tagName, label.title, label.textContent]).toEqual(['SPAN', 'Select all will NOT work', first.text]);
    expect(column.headerFilter.dataSource.map((i: any) => i.value)).toEqual([
      ['attendings__meets__slug', '=', 'member'],
      ['attendings__meets__slug', '<>', 'member'],
    ]);
    expect(column.calculateCellValue(joined(27))).toBe(27);
    expect(column.calculateCellValue(row())).toBeNull();
  });

  it('derives the hidden columns', () => {
    const folkattendee_set = [{ folk: { category: 0, display_name: 'Lee family' } }, { folk: { category: 25, display_name: 'x' } }];
    expect(familiesOf({ folkattendee_set })).toBe('Lee');
    expect(maybeBirthday({ estimated_birthday: '1800-05-02' })).toBe('????-05-02');
    expect(maybeBirthday({})).toBeNull();
  });
});

describe('spreadsheet cells', () => {
  const context = { meetSlugs: new Set(['member']), pausedCategory: 27, attendeeBaseUrl: 'http://h/persons/attendee/' };
  const write = (column: any, value: any, data: any = { id: 'a1' }) => {
    const excelCell: any = {};
    customizeExcelCell({ gridCell: { rowType: 'data', column, value, data }, excelCell }, context);
    return excelCell;
  };

  it('writes names as links and contacts as text', () => {
    expect(write({ dataField: 'infos.names', name: 'infos.names.original' }, { original: 'Ann' }).value).toEqual({
      text: 'Ann',
      hyperlink: 'http://h/persons/attendee/a1',
    });
    const phones = write({ dataField: 'infos.contacts', name: 'infos.contacts.phones' }, { phone1: '+1', phone2: '+2' });
    expect(phones).toMatchObject({ value: '+1,+2', numFmt: '@' });
  });

  it('writes participation as Yes, No or Paused', () => {
    const column = { dataField: 'member', name: 'member' };
    expect([write(column, 6).value, write(column, null).value, write(column, 27).value]).toEqual(['Yes', 'No', 'Paused']);
  });
});

describe('attendees store', () => {
  afterEach(() => vi.unstubAllGlobals());

  const reply = (body: unknown, type = 'application/json') =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers: { 'content-type': type } });

  it('asks for the chosen activities, and for everything while exporting', async () => {
    const fetch = vi.fn().mockImplementation(async () => reply({ data: [], totalCount: 0 }));
    vi.stubGlobal('fetch', fetch);
    let exporting = false;
    const onLoaded = vi.fn();
    const store = createAttendeesStore('/a/', { meetIds: () => [8, 3], isExporting: () => exporting, onLoaded });
    await store.load({ skip: 0, take: 10, requireTotalCount: true });
    exporting = true;
    await store.load({});
    expect(fetch.mock.calls.map(([url]) => decodeURIComponent(url))).toEqual([
      '/a/?meets=[8,3]&skip=0&take=10&requireTotalCount=true',
      '/a/?meets=[8,3]&take=99999',
    ]);
  });

  it('rejects a refusal page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply('no', 'text/html')));
    const store = createAttendeesStore('/a/', { meetIds: () => [], isExporting: () => false, onLoaded: () => {} });
    // DevExtreme's store answers with its own thenable, so catch rather than `rejects`.
    const failure = await store.load({}).then(
      () => null,
      (error: unknown) => error,
    );
    expect(String(failure)).toContain(LOAD_ERROR);
  });
});
