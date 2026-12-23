import { describe, expect, it } from 'vitest';
import { toParams } from '../shared/http';
import {
  NO_RULE_TEXT,
  assembliesOfMeets,
  collectMeetRules,
  defaultFrom,
  defaultTill,
  groupedSlugs,
  isFromValid,
  isTillValid,
  sameSelection,
  scheduleHelpText,
  selectTags,
  statsParams,
  toMinuteISO,
} from './logic';

const groups = [
  {
    key: 'A',
    items: [
      { slug: 'one', assembly: 5, start: '2020-05-12T12:00:00Z', finish: '2200-05-12T12:00:00Z', schedule_rules: [] },
      { slug: 'two', assembly: 5, start: '2020-05-12T12:00:00Z', finish: '2200-05-12T12:00:00Z', schedule_rules: [] },
    ],
  },
  { key: 'B', items: [{ slug: 'three', assembly: 7, schedule_rules: [] }] },
];

const selection = {
  meets: ['one', 'two'],
  characters: ['c'],
  categories: [9],
  teams: ['4'],
  from: new Date('2026-10-01T07:00:41.500Z'),
  till: null,
};

describe('meet schedules', () => {
  const rules = collectMeetRules(groups);

  it('indexes meets by slug and finds their assemblies once each', () => {
    expect(Object.keys(rules)).toEqual(['one', 'two', 'three']);
    expect(assembliesOfMeets(rules, ['one', 'two', 'three', 'unknown'])).toEqual([5, 7]);
    expect(assembliesOfMeets(rules, undefined)).toEqual([]);
  });

  it('says so when a meet has no schedule', () => {
    expect(scheduleHelpText(rules.one)).toBe(NO_RULE_TEXT);
    expect(scheduleHelpText({ ...rules.one, rules: [{ rule: null, start: '', end: '', location: '' }] })).toMatch(
      new RegExp(`^${NO_RULE_TEXT} from .* to `),
    );
  });

  it('lists each rule with its place and the life of the meet', () => {
    const start = '2026-01-04T19:00:00Z';
    const end = '2026-01-04T20:00:00Z';
    const text = scheduleHelpText({ ...rules.one, rules: [{ rule: 'Weekly', start, end, location: 'Hall' }] }, 'en-US');
    const format: Intl.DateTimeFormatOptions = { weekday: 'long', hour: 'numeric', minute: 'numeric' };
    expect(text).toBe(
      `Weekly ${new Date(start).toLocaleString('en-US', format)} ~ ${new Date(end).toLocaleString('en-US', format)}@Hall` +
        ` from ${new Date(rules.one.meetStart).toDateString()} to ${new Date(rules.one.meetFinish).toDateString()}`,
    );
  });
});

describe('tag selections', () => {
  it('compares without reordering either side', () => {
    const a = ['b', 'a'];
    expect(sameSelection(a, ['a', 'b'])).toBe(true);
    expect(sameSelection(a, ['a'])).toBe(false);
    expect(sameSelection(a, undefined)).toBeUndefined();
    expect(a).toEqual(['b', 'a']);
  });

  it('selects everything in every group, or exactly what it is given', () => {
    expect(groupedSlugs(groups)).toEqual(['one', 'two', 'three']);
    const set: any[] = [];
    const tagBox = { option: (name: string, value?: any) => (name === 'items' ? groups : set.push(value)) };
    selectTags(tagBox);
    selectTags(tagBox, ['two']);
    selectTags(undefined, ['two']);
    expect(set).toEqual([['one', 'two', 'three'], ['two']]);
  });
});

describe('dates', () => {
  const at = (time: string) => new Date(`2026-03-01T${time}Z`);

  it('queries with the minute the date box shows', () => {
    expect(toMinuteISO(at('10:20:59.999'))).toBe('2026-03-01T10:20:00.000Z');
    expect(toMinuteISO(null)).toBeNull();
  });

  it('rejects a Till that is not after From, and allows either to be empty', () => {
    expect(isFromValid(at('10:00:00'), at('11:00:00'))).toBe(true);
    expect(isFromValid(at('11:00:00'), at('10:00:00'))).toBe(false);
    expect(isTillValid(at('10:00:00'), at('11:00:00'))).toBe(false);
    expect(isFromValid(at('11:00:00'), null)).toBe(true);
    expect(isTillValid(null, at('11:00:00'))).toBe(true);
  });

  it('opens on the last hour and the coming month', () => {
    const now = new Date(2026, 0, 15, 12, 30);
    expect(defaultFrom(now)).toEqual(new Date(2026, 0, 15, 11, 30));
    expect(defaultTill(now)).toEqual(new Date(2026, 1, 15, 12, 30));
    expect(now).toEqual(new Date(2026, 0, 15, 12, 30));
  });
});

describe('statsParams', () => {
  it('has nothing to ask without a meet and a category', () => {
    expect(statsParams({ ...selection, meets: [] }, {})).toBeNull();
    expect(statsParams({ ...selection, categories: [] }, {})).toBeNull();
  });

  it('encodes the query the server has always been sent', () => {
    const params = statsParams(selection, {
      skip: 0,
      take: 20,
      requireTotalCount: true,
      sort: [{ selector: 'count', desc: true }],
      group: null,
    })!;
    expect(decodeURIComponent(toParams(params).toString())).toBe(
      'meets[]=one&meets[]=two&categories[]=9&take=20&start=2026-10-01T07:00:00.000Z&finish=' +
        '&characters[]=c&teams[]=4&skip=0&requireTotalCount=true&sort=[{"selector":"count","desc":true}]',
    );
  });

  it('leaves empty character and team filters out', () => {
    const params = statsParams({ ...selection, characters: [], teams: [] }, {})!;
    expect(Object.keys(params)).toEqual(['meets', 'categories', 'take', 'start', 'finish']);
  });
});
