import { describe, expect, it } from 'vitest';
import { HttpError, toParams } from './http';
import {
  NO_SCHEDULE_TEXT,
  addLoadOptions,
  allGroupedSelected,
  defaultFinish,
  defaultFrom,
  defaultTill,
  describeSchedule,
  groupedSlugs,
  isWindowValid,
  responseText,
  setList,
  toQueryDate,
  toStoreError,
  type Meet,
} from './occasionLogic';

const meet = (rules: Meet['schedule_rules']): Meet => ({
  id: 1,
  slug: 'sunday',
  display_name: 'Sunday',
  assembly: 5,
  start: '2020-05-12T12:00:00Z',
  finish: '2200-05-12T12:00:00Z',
  schedule_rules: rules,
});

describe('date window', () => {
  it('defaults to an hour ago until a month from now without touching "now"', () => {
    const now = new Date('2026-03-10T12:30:00Z');
    expect(now.getTime() - defaultFrom(now).getTime()).toBe(3600_000);
    expect(defaultTill(now).getMonth()).toBe(3);
    expect(now.toISOString()).toBe('2026-03-10T12:30:00.000Z');
  });

  it('queries whole minutes and sends nothing for an empty box', () => {
    expect(toQueryDate(new Date('2026-03-10T12:30:45.678Z'))).toBe('2026-03-10T12:30:00.000Z');
    expect(toQueryDate(null)).toBeNull();
  });

  it('wants From before Till, and allows either to be empty', () => {
    const early = new Date('2026-01-01T00:00:00Z');
    const late = new Date('2026-02-01T00:00:00Z');
    expect(isWindowValid(early, late)).toBe(true);
    expect(isWindowValid(late, early)).toBe(false);
    expect(isWindowValid(early, early)).toBe(false);
    expect(isWindowValid(null, early)).toBe(true);
    expect(isWindowValid(late, null)).toBe(true);
  });
});

describe('grouped tags', () => {
  const groups = [
    { key: 'a', items: [{ slug: 'x' }, { slug: 'y' }] },
    { key: 'b', items: [{ slug: 'z' }] },
  ];

  it('flattens the groups', () => {
    expect(groupedSlugs(groups)).toEqual(['x', 'y', 'z']);
    expect(groupedSlugs(undefined)).toEqual([]);
  });

  it('knows when everything is selected, in any order', () => {
    const selected = ['z', 'x', 'y'];
    expect(allGroupedSelected(groups, selected)).toBe(true);
    expect(selected).toEqual(['z', 'x', 'y']);
    expect(allGroupedSelected(groups, ['x', 'y'])).toBe(false);
    expect(allGroupedSelected([], [])).toBe(false);
  });
});

describe('describeSchedule', () => {
  it('says so when the meet has no schedules', () => {
    expect(describeSchedule(meet([]))).toEqual({ ruleCount: 0, duration: 0, text: NO_SCHEDULE_TEXT });
    expect(describeSchedule(meet([{ rule: null, start: '', end: '' }])).ruleCount).toBe(0);
  });

  it('lists each rule, counts them and takes the last duration', () => {
    const result = describeSchedule(
      meet([
        { rule: 'Every Sunday', start: '2020-02-09T10:00:00Z', end: '2020-02-09T11:25:00Z', location: 'Hall' },
        { rule: 'Weekly', start: '2020-02-09T13:00:00Z', end: '2020-02-09T14:00:00Z', location: 'Room' },
      ]),
      'en-US',
    );
    expect(result.ruleCount).toBe(2);
    expect(result.duration).toBe(60);
    expect(result.text).toContain('Every Sunday 2/9/2020');
    expect(result.text).toContain('@Hall, Weekly Sunday');
    expect(result.text).toMatch(/@Room from Tue May 12 2020 to \w{3} May 12 2200$/);
  });
});

describe('defaultFinish', () => {
  it('uses the first rule length', () => {
    const rules = [{ rule: 'Weekly', start: '2020-02-09T10:00:00Z', end: '2020-02-09T11:25:00Z' }];
    expect(defaultFinish('2026-01-01T10:00:00Z', meet(rules)).toISOString()).toBe('2026-01-01T11:25:00.000Z');
  });

  it('falls back to 90 minutes', () => {
    expect(defaultFinish('2026-01-01T10:00:00Z', meet([])).toISOString()).toBe('2026-01-01T11:30:00.000Z');
  });
});

describe('query strings', () => {
  it('JSON encodes only the load options that have a value', () => {
    const args = addLoadOptions(
      { take: 20 },
      { skip: 0, take: 19, filter: null, sort: [], requireTotalCount: false, userData: {} },
    );
    expect(args).toEqual({ take: '19', skip: '0', requireTotalCount: 'false' });
  });

  it('sends what jQuery sent: null as empty, undefined not at all', () => {
    const params: Record<string, any> = { searchExpr: undefined, searchValue: null };
    setList(params, 'meets', ['a', 'b']);
    setList(params, 'assemblies', 5);
    expect(decodeURIComponent(toParams(params).toString())).toBe(
      'searchValue=&meets[]=a&meets[]=b&assemblies[]=5',
    );
  });
});

describe('request errors', () => {
  it('shows a grid the status text, as jQuery did', () => {
    const error = new HttpError(403, { detail: 'No.' }, '/x/');
    expect(toStoreError(error).message).toBe('Forbidden');
    expect(toStoreError(new Error('other')).message).toBe('other');
  });

  it('gives back the response text', () => {
    expect(responseText(new HttpError(500, '<h1>boom</h1>', '/x/'))).toBe('<h1>boom</h1>');
    expect(responseText(new HttpError(400, { success: false }, '/x/'))).toBe('{"success":false}');
  });
});
