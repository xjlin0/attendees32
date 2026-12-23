import { describe, expect, it, vi } from 'vitest';
import { allMeetSlugs, batchMessage, generateParams, popupTitle, readyToGenerate, type GenerateState } from './logic';

describe('allMeetSlugs', () => {
  it('reads grouped and flat lists', () => {
    expect(allMeetSlugs([{ items: [{ slug: 'a' }, { slug: 'b' }] }, { slug: 'c' }])).toEqual(['a', 'b', 'c']);
    expect(allMeetSlugs()).toEqual([]);
  });
});

describe('readyToGenerate', () => {
  const ready: GenerateState = {
    ruleCount: 1,
    editing: true,
    from: new Date('2026-01-01'),
    till: new Date('2026-02-01'),
    meets: ['rock'],
    formValid: () => true,
  };

  it('needs a scheduled single meet, editing, and a till after from', () => {
    expect(readyToGenerate(ready)).toBe(true);
    expect(readyToGenerate({ ...ready, from: null })).toBe(true);
    for (const over of [
      { ruleCount: 0 },
      { editing: false },
      { till: null },
      { from: new Date('2026-03-01') },
      { meets: [] },
      { meets: ['rock', 'ezra'] },
      { formValid: () => false },
    ]) {
      expect(readyToGenerate({ ...ready, ...over })).toBe(false);
    }
  });

  it('does not light up validation errors while editing is off', () => {
    const formValid = vi.fn(() => true);
    readyToGenerate({ ...ready, editing: false, formValid });
    expect(formValid).not.toHaveBeenCalled();
  });
});

describe('generateParams', () => {
  it('starts now when "From" is empty', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T07:00:12.000Z'));
    expect(generateParams('uuid', null, new Date('2027-01-23T07:42:30.000Z'))).toEqual({
      attendee: 'uuid',
      begin: '2026-12-23T07:00:12.000Z',
      end: '2027-01-23T07:42:00.000Z',
    });
    vi.useRealTimers();
  });
});

describe('texts', () => {
  it('titles the popup by editing mode', () => {
    expect(popupTitle('Ann', true)).toBe('Editing attendance: Ann');
    expect(popupTitle(undefined, false)).toBe('Read only Info:  (enable editing for modifications)');
  });

  it('summarises a generated batch', () => {
    expect(batchMessage({ gathering_created: 2, attendance_created: 3, begin: '2026-01-01', end: '2026-02-01' })).toMatch(
      /^Batch processed, 2 gatherings and 3 attendances successfully created between .+ & .+$/,
    );
  });
});
