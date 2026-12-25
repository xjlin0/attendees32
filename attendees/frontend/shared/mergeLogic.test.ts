import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  label, shown, screenModel, picksFrom, matchLine, reason, gradesFromPage, mergeRecords, type MergePreview,
} from './mergeLogic';

const preview: MergePreview = {
  primary: { id: 'old', name: 'Old One' },
  duplicate: { id: 'new', name: 'New One' },
  details: {
    actual_birthday: { primary: '2011-01-01', duplicate: '2011-02-03' },
    deathday: { primary: null, duplicate: null },
    division: { primary: 1, duplicate: 1 },
    'fixed.food_pref': { duplicate: 'no nuts' },
    'fixed.grade': { primary: 2, duplicate: '3' },
    first_name: { primary: 'Ann', duplicate: '' },
    photo: { primary: 'a.jpg', duplicate: 'b.jpg' },
  },
  contacts: {
    phone1: { value: '+1555', from: 'primary' },
    email1: { value: 'a@b.org', from: 'duplicate' },
    phone2: { value: '+1666', from: 'duplicate' },
  },
  moves: { enrollments: 1, attendances: 2, memberships: 0, addresses: 1, notes: 1, statuses: 2, registrations: 1 },
};

describe('merge screen', () => {
  it('names fields, fixed ones included', () => {
    expect(label('actual_birthday')).toBe('Birthday');
    expect(label('fixed.food_pref')).toBe('Food pref');
    expect(label('unknown')).toBe('unknown');
  });

  it('reads values as people do', () => {
    expect(shown('gender', '', {}, [])).toEqual({ text: 'blank', blank: true });
    expect(shown('division', 1, { 1: 'Youth' }, []).text).toBe('Youth');
    expect(shown('division', 9, {}, []).text).toBe('9');
    expect(shown('photo', 'x.jpg', {}, []).text).toBe('a photo');
    expect(shown('fixed.grade', 1, {}, ['K', 'First']).text).toBe('First');
    expect(shown('fixed.grade', 7, {}, ['K']).text).toBe('7');
    expect(shown('estimated_birthday', false, {}, []).text).toBe('false');
  });

  it('sorts the details into choose, one side only, same and photo', () => {
    const model = screenModel(preview, { 1: 'Youth' }, ['a', 'b', 'c', 'd']);
    expect(model.choose.map((r) => r.name)).toEqual(['actual_birthday', 'fixed.grade']);
    expect(model.choose[1].options.map((o) => [o.side, o.value.text])).toEqual([['primary', 'c'], ['duplicate', 'd']]);
    expect(model.one.map((r) => [r.name, r.from, r.value.text])).toEqual([
      ['deathday', 'duplicate', 'blank'],
      ['fixed.food_pref', 'duplicate', 'no nuts'],
      ['first_name', 'primary', 'Ann'],
    ]);
    expect(model.same.map((r) => [r.label, r.value.text])).toEqual([['Division', 'Youth']]);
    expect(model.moves.map((r) => r.text)).toEqual([
      '1 enrollment', '2 check-ins', '0 memberships', '1 address', '1 note', '2 statuses', '1 registration',
      "the older record's stays; the other can be uploaded afterwards",
    ]);
  });

  it('groups contacts by kind and marks the ones in the directory', () => {
    const model = screenModel(preview, {}, []);
    expect(model.contacts.map((k) => k.label)).toEqual(['Phones', 'Emails']);
    expect(model.contacts[0].lines.map((l) => l.note)).toEqual([
      'phone1, in directory · older record', 'phone2 · newer record',
    ]);
  });

  it('writes only what was picked from the newer record', () => {
    expect(picksFrom(preview, { actual_birthday: 'duplicate', 'fixed.grade': 'primary' }))
      .toEqual({ actual_birthday: '2011-02-03' });
  });

  it('reads the grade names from the page', () => {
    document.body.innerHTML = '<script id="organization-grade-converter" type="application/json">["K"]</script>';
    expect(gradesFromPage()).toEqual(['K']);
    document.body.innerHTML = '';
    expect(gradesFromPage()).toEqual([]);
  });

  it('describes a match on one line', () => {
    expect(matchLine({
      first_name: 'Jo', last_name: 'Li', actual_birthday: '2010-01-01', is_removed: true,
      infos: { names: {}, contacts: { phone1: '+1555' } },
      folkattendee_set: [{ folk: { category: 0, display_name: 'Li family' } }, { folk: { category: 25, display_name: 'x' } }],
    })).toEqual({ name: 'Jo Li', details: ['2010-01-01', 'Li family', '+1555'], removed: true });
  });

  it('prefers the server’s reason', () => {
    expect(reason({ body: { detail: 'no' } }, 'fallback')).toBe('no');
    expect(reason({ body: { primary: 'name one' } }, 'fallback')).toBe('name one');
    expect(reason(new Error('network'), 'fallback')).toBe('fallback');
  });
});

describe('mergeRecords', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

  it('merges, then patches the picks onto a fresh read of the merged record', async () => {
    const fetch = vi.fn().mockImplementation(async (url: string, init: RequestInit) =>
      reply(init.method === 'GET' ? { infos: { fixed: { a: 1 }, contacts: { phone1: 'x' } } } : {}));
    vi.stubGlobal('fetch', fetch);
    await mergeRecords(preview, { actual_birthday: '2011-02-03', 'fixed.grade': '3' });
    expect(fetch.mock.calls.map(([url, init]) => [init.method, url])).toEqual([
      ['POST', '/persons/api/datagrid_data_attendee/new/merge/'],
      ['GET', '/persons/api/datagrid_data_attendee/old/'],
      ['PATCH', '/persons/api/datagrid_data_attendee/old/'],
    ]);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ primary: 'old' });
    expect(fetch.mock.calls[2][1].headers['X-Target-Attendee-Id']).toBe('old');
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
      actual_birthday: '2011-02-03',
      infos: { fixed: { a: 1, grade: '3' }, contacts: { phone1: 'x' } },
    });
  });

  it('stops after the merge when nothing was picked', async () => {
    const fetch = vi.fn().mockImplementation(async () => reply({}));
    vi.stubGlobal('fetch', fetch);
    await mergeRecords(preview, {});
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
