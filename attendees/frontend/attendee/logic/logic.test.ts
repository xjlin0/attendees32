import { describe, expect, it } from 'vitest';
import { attendingButtons, attendingsById, registrationIsFree } from './attendings';
import { customContactKeys, merge2d, trimContacts } from './contacts';
import { familiesOf, newMemberLink } from './families';
import { folkInsertBody, folkUpdateBody, isBigFile } from './folk';
import { applySchedulerChange, completeFolkInfos, isSecretFor, newFolkInfos, newPastInfos, updatedPastInfos } from './infos';
import { formatPhone, PHONE_PATTERN, unformatPhone } from './phone';
import { adoptFamily, applyTypedAddress, mapLink, placeLines, placeSaved, removeButton } from './places';
import { birthdayProblem, cleanPartialDate } from './rules';
import { duplicateFilter, lookupArgs } from './search';
import { completeSubmission, savedUrl } from './submit';

describe('phone numbers', () => {
  it.each([
    ['+15105550032', '+1(510)555-0032'],
    ['+86139123456', '+86(13)9123-456'],
    ['+861012345678', '+86(101)2345-678'],
    ['+886912345678', '+886(912)345-678'],
    ['+8869123456789', '+8869123456789'],
    ['+8862123456789', '+8862123456789'],
    ['+85212345678', '+(852)1234-5678'],
    ['+6591234567', '+65()9123-4567'],
    ['+60821234567', '+60(8)2123-4567'],
    ['+60312345678', '+60(3)1234-5678'],
    ['+447911123456', '+447911123456'],
    ['', ''],
  ])('shows %s as %s', (raw, shown) => expect(formatPhone(raw)).toBe(shown));

  it('stores what was typed without the grouping', () => {
    expect(unformatPhone('+1(510)123-4567,890')).toBe('+15101234567,890');
    expect(PHONE_PATTERN.test('+1(510)123-4567')).toBe(true);
    expect(PHONE_PATTERN.test('555-1234')).toBe(false);
  });
});

describe('contacts', () => {
  it('lists only the contacts that need a field of their own', () => {
    expect(customContactKeys({ phone1: '1', email2: '', WeChat1: 'a' })).toEqual(['WeChat1']);
  });

  it('trims and drops emptied contacts', () => {
    expect(trimContacts({ ' WeChat1 ': ' abc ', phone1: '', phone2: '   ', email1: null })).toEqual({ WeChat1: 'abc' });
  });

  it('merges two levels, the new values winning', () => {
    const next: any = { show_secret: { a: true }, comment: 'new' };
    merge2d(next, { show_secret: { b: true }, comment: 'old', body: null, schedulers: { x: false } });
    expect(next).toEqual({ show_secret: { a: true, b: true }, comment: 'new', body: null, schedulers: { x: false } });
  });
});

describe('infos written by the grids', () => {
  it('flags a row as secret for the current user only', () => {
    expect(isSecretFor({ show_secret: { me: true } }, 'me')).toBe(true);
    expect(isSecretFor({ show_secret: { you: true } }, 'me')).toBe(false);
    expect(isSecretFor(undefined, 'me')).toBe(false);
    expect(newPastInfos({ show_secret: true, comment: 'c' }, 'me')).toEqual({ show_secret: { me: true }, comment: 'c' });
    expect(newPastInfos(undefined, 'me')).toEqual({ show_secret: {}, comment: undefined });
  });

  it('folds an edit into the old infos', () => {
    const old = { show_secret: { you: true, me: true }, comment: 'a', other: 1 };
    expect(updatedPastInfos({ show_secret: false }, old, 'me')).toEqual({ show_secret: { you: true }, comment: 'a', other: 1 });
    expect(updatedPastInfos({ comment: 'b' }, old, 'me').comment).toBe('b');
  });

  it('builds a new relationship from what the editors reported', () => {
    expect(newFolkInfos({ infos: {} }, { comment: 'x', show_secret: true }, 'me')).toEqual({
      show_secret: { me: true },
      updating_attendees: {},
      comment: 'x',
      body: null,
    });
    expect(newFolkInfos({}, { comment: null, show_secret: true }, 'me').show_secret).toEqual({});
    const change: any = { show_secret: true };
    completeFolkInfos(change, { show_secret: { you: true } }, 'me');
    expect(change.show_secret).toEqual({ you: true, me: true });
  });

  it('writes scheduler flags on the record, and turns them off when the row goes', () => {
    const record = { infos: { schedulers: {}, emergency_contacts: {} } as any };
    expect(applySchedulerChange(record, 'a', { infos: {} }, false)).toBe(false);
    expect(applySchedulerChange(record, 'a', { schedulers: true }, false)).toBe(true);
    expect(record.infos.schedulers).toEqual({ a: true });
    // deleting hands over the record's own infos, whose maps are then replaced by "off"
    expect(applySchedulerChange(record, 'a', record.infos, true)).toBe(true);
    expect(record.infos).toEqual({ schedulers: { a: false }, emergency_contacts: { a: false } });
  });
});

describe('dates', () => {
  const now = new Date(2026, 5, 15);
  it('explains why a birthday is refused', () => {
    expect(birthdayProblem(null, now)).toBeNull();
    expect(birthdayProblem('2020-01-01', now)).toBeNull();
    expect(birthdayProblem('2027-01-01', now)).toBe("Birthday can't be future");
    expect(birthdayProblem('0080-01-01', now)).toContain('4 digit');
  });

  it('tidies a partial date', () => {
    expect(cleanPartialDate(' 2001--09- ')).toBe('2001-09');
    expect(cleanPartialDate('')).toBeNull();
    expect(cleanPartialDate(undefined)).toBeNull();
  });
});

describe('the registrant/group buttons', () => {
  it('keeps one per live attending', () => {
    expect(Object.keys(attendingsById([{ attending_id: 1 }, { attending_id: 2, attending_is_removed: true }]))).toEqual(['1']);
  });

  it('labels them as the record sees them', () => {
    const labels = attendingButtons(
      [
        { attending_id: 1, attending_label: 'CR2026 (Ann Lee helping)' },
        { attending_id: 2, registrant: 'Ann Lee', registration_assembly: 'Choir' },
        { attending_id: 3, registrant: 'Bob' },
        { attending_id: 4, attending_label: 'a   b' },
        { attending_id: 5 },
        {},
      ],
      'Ann Lee',
    );
    expect(labels.map((b) => [b.label, b.title])).toEqual([
      ['Self helping', 'Self helping'],
      ['Self Choir', 'Ann Lee'],
      ['Bob Generic', 'Bob'],
      ['a b', 'a b'],
      ['Self', 'Self'],
    ]);
  });
});

const owner = { attendeeId: 'me', attendeeContentType: 85, familyContentType: '83', canAddPersonalAddress: true };
const place = (id: string, extra: object = {}) => ({
  id,
  street: '1 Main St, USA',
  display_name: 'main',
  address: { raw: '1 Main St', latitude: 1, longitude: 2 },
  ...extra,
});
const record = {
  infos: { names: { original: 'Ann' } },
  places: [place('p1', { address: { raw: 'r' } })],
  folkattendee_set: [
    { folk: { id: 'f1', category: 0, display_name: 'Lee family', places: [place('p2', { display_name: 'Main St' })] } },
    { folk: { id: 'c1', category: 25, display_name: 'circle', places: [] } },
  ],
};

describe('one registration per group and registrant', () => {
  it('is free when nothing was found, or only the registration being edited', () => {
    expect(registrationIsFree([], {})).toBe(true);
    expect(registrationIsFree([{ registration: { id: 7 } }], { id: 7 })).toBe(true);
  });

  it('is taken by another registration, or by more than one', () => {
    expect(registrationIsFree([{ registration: { id: 8 } }], { id: 7 })).toBe(false);
    expect(registrationIsFree([{ registration: { id: 8 } }], {})).toBe(false);
    expect(registrationIsFree([{ registration: { id: 7 } }, { registration: { id: 7 } }], { id: 7 })).toBe(false);
  });

  it('counts an attending without a registration as somebody else', () => {
    expect(registrationIsFree([{ registration: null }], {})).toBe(false);
  });
});

describe('addresses', () => {
  it('has a line for the person and one per family', () => {
    const lines = placeLines(record, owner);
    expect(lines.map((l) => [l.label, l.cssClass])).toEqual([
      ['Personal', 'list-group-item'],
      ['Lee family', 'list-group-item f1'],
    ]);
    expect(lines[0].buttons.map((b) => [b.text, b.state, b.needsGeocoding])).toEqual([
      ['Add new address+', 'add', undefined],
      ['main: 1 Main St', 'open', true],
    ]);
    // the display name is not repeated when the street already says it
    expect(lines[1].buttons[1]).toMatchObject({ text: '1 Main St', needsGeocoding: false, objectId: 'f1' });
    expect(placeLines(record, { ...owner, canAddPersonalAddress: false })[0].buttons).toHaveLength(1);
  });

  it('holds a placeholder until there is a family, which then takes its line', () => {
    const lines = placeLines({ ...record, folkattendee_set: [] }, owner);
    expect(lines[1].cssClass).toBe('list-group-item no-family');
    expect(lines[1].buttons[0].state).toBe('off');
    adoptFamily(lines, { id: 'f9', display_name: 'New family' }, '83');
    expect(lines[1].label).toBe('New family');
    expect(lines[1].buttons[0]).toMatchObject({ state: 'add', objectId: 'f9', contentType: '83', text: 'Add new address+' });
    expect(lines[1].buttons[0].cssClass).toContain('place-button-new');
  });

  it('renames the saved button, or adds one after "new"', () => {
    const lines = placeLines(record, owner);
    const saved = { id: 'p3', display_name: 'work', address: { raw: 'x', formatted: 'Ann: 2 Oak' } };
    placeSaved(lines, lines[0].buttons[0], saved);
    expect(lines[0].buttons[1]).toMatchObject({
      value: 'p3',
      text: 'work: Ann: 2 Oak',
      desc: 'attendee address (Ann: 2 Oak)',
      needsGeocoding: true,
      state: 'open',
    });
    expect(lines[0].buttons[1].cssClass).not.toContain('place-button-new');
    placeSaved(lines, lines[0].buttons[1], { ...saved, display_name: 'gym' });
    expect(lines[0].buttons[1].text).toBe('gym: Ann: 2 Oak');
    removeButton(lines, lines[0].buttons[1]);
    expect(lines[0].buttons).toHaveLength(2);
  });

  it('writes a typed address as a new one, or over the existing one', () => {
    const parts = {
      streetNumber: ' 123 ',
      route: 'Main St',
      extra: '',
      city: 'Fremont',
      zip: '94536',
      state: { name: 'California', code: 'CA', country_name: 'USA', country_code: 'US' },
    };
    const fresh: any = { address: { type: 'street' } };
    applyTypedAddress(fresh, parts, 'Lee family');
    expect(fresh.address.raw).toBe('new');
    expect(fresh.address.new_address).toMatchObject({
      raw: '123, Main St, Fremont, CA, 94536, USA',
      formatted: 'Lee family: 123, Main St, Fremont, CA, 94536, USA',
      extra: '',
      state_code: 'CA',
    });
    const existing: any = { address: { id: 3, raw: 'old' } };
    applyTypedAddress(existing, { ...parts, zip: undefined }, 'Ann');
    expect(existing.address).toEqual({
      id: 3,
      raw: '123, Main St, Fremont, CA, USA',
      formatted: 'Ann: 123, Main St, Fremont, CA, USA',
    });
    expect(mapLink('1 Main St')).toBe('https://www.google.com/maps/place/1+Main+St');
  });
});

describe('families', () => {
  it('links to a new member of each', () => {
    expect(familiesOf(record).map((f) => f.id)).toEqual(['f1']);
    expect(newMemberLink({ id: 'f1', display_name: 'Lee', category: 0 })).toEqual({
      familyId: 'f1',
      href: 'new?familyId=f1&familyName=for%20Lee',
      title: 'Add a new member to Lee family',
      text: '+New member to Lee  family',
    });
  });
});

describe('relationship uploads', () => {
  const entries = (body: FormData) => [...body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : (v as File).name]);
  const file = new File(['0123456789'], 'note.txt');

  it('sends only what changed, JSON encoded except the dates', () => {
    const body = folkUpdateBody({ folk: { id: 'f' }, start: null, finish: '2026-01-02', schedulers: false, infos: { a: 1 }, file: 'File attached' }, { file });
    expect(entries(body)).toEqual([
      ['folk', 'f'],
      ['start', ''],
      ['finish', '2026-01-02'],
      ['schedulers', 'false'],
      ['infos', '{"a":1}'],
      ['file', 'note.txt'],
    ]);
    expect(entries(folkUpdateBody({}, { file, clearFile: true }))).toEqual([['file', '']]);
  });

  it('sends a new relationship', () => {
    const body = folkInsertBody({ folk: { id: 'f' }, display_order: 3000, infos: {}, file: 'File attached' }, { file });
    expect(entries(body)).toEqual([['folk', 'f'], ['display_order', '3000'], ['infos', '{}'], ['file', 'note.txt']]);
    expect(isBigFile(file)).toBe(false);
    expect(isBigFile(undefined)).toBe(false);
  });
});

describe('saving the record', () => {
  const body = () => {
    const data = new FormData();
    data.set('folk_id', 'new');
    data.set('role', '4');
    data.set('first_name', 'A');
    return data;
  };

  it('moves the family choice into headers for a new person', () => {
    const data = body();
    const headers = completeSubmission(data, {}, { isNew: true, addToFamily: true, joinMeetId: '5', joinCharacter: 'slug', joinGathering: '9' });
    expect(headers).toEqual({ 'X-Add-Folk': 'new', 'X-Folk-Role': '4', 'X-Join-Meet': '5', 'X-Join-Character': 'slug', 'X-Join-Gathering': '9' });
    expect([...data.keys()]).toEqual(['first_name']);
  });

  it('adds nothing for an existing one', () => {
    expect(completeSubmission(body(), { 'X-Add-Past': 37 }, { isNew: false, addToFamily: true, joinMeetId: '5' })).toEqual({ 'X-Add-Past': '37' });
  });

  it('reloads the record, or opens the one just created', () => {
    expect(savedUrl('http://h/persons/attendee/abc', 'x')).toBe('http://h/persons/attendee/abc?success=Saving+attendee+success');
    expect(savedUrl('http://h/persons/attendee/new?familyId=1', 'x')).toBe('http://h/persons/attendee/x?familyId=1&success=Saving+attendee+success');
  });
});

describe('lookups', () => {
  it('searches duplicates by any typed name or phone', () => {
    expect(duplicateFilter(['', null, undefined])).toBeNull();
    expect(duplicateFilter(['Ann', '', 'Lee'])).toBe('[["infos","contains","Ann"],"or",["infos","contains","Lee"],"or"]');
  });

  it('forwards only the load options that say something', () => {
    expect(lookupArgs({ skip: 0, take: 20, searchValue: null, sort: [], filter: {}, searchExpr: 'name', other: 1 })).toEqual({
      skip: 0,
      take: 20,
      searchExpr: 'name',
    });
  });
});
