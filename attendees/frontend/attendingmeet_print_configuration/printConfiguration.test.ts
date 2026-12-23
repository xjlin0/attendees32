import { describe, expect, it } from 'vitest';
import { allTagSlugs, buildPrintQuery, defaultReportDate } from './printConfiguration';

describe('buildPrintQuery', () => {
  it('sends the answers in form order and repeats divisions at the end', () => {
    const query = buildPrintQuery({
      reportTitle: 'A & B',
      newLines: 2,
      senderColor: '#0062AE',
      divisions: ['one', 'two'],
      meet: 'sunday',
      showPaused: false,
    });
    expect(query.toString()).toBe(
      'reportTitle=A+%26+B&newLines=2&senderColor=%230062AE&meet=sunday&showPaused=false&divisions=one&divisions=two',
    );
  });

  it('leaves out what was never answered', () => {
    expect(buildPrintQuery({ meet: 'sunday', divisions: ['one'] }).has('showPaused')).toBe(false);
  });
});

describe('allTagSlugs', () => {
  it('reads flat and grouped options', () => {
    expect(allTagSlugs([{ slug: 'a' }, { key: 'group', items: [{ slug: 'b' }, { slug: 'c' }] }])).toEqual(['a', 'b', 'c']);
  });

  it('is empty before anything has loaded', () => {
    expect(allTagSlugs(undefined)).toEqual([]);
  });
});

describe('defaultReportDate', () => {
  it('is a long English date', () => {
    expect(defaultReportDate(new Date(2026, 0, 5))).toBe('January 05, 2026');
  });
});
