import { describe, it, expect } from 'vitest';
import {
  addMonths,
  checkDateRange,
  hasKidMeet,
  initialFilter,
  meetScheduleHelpText,
  resetFilterValues,
} from './rosterFilter';

const now = new Date(2026, 4, 15, 12);

describe('initialFilter', () => {
  it('defaults to three months back until next month, siblings shown', () => {
    const filter = initialFilter(() => undefined, now);
    expect(filter.meets).toEqual([]);
    expect(filter.startDate).toEqual(new Date(2026, 1, 15, 12));
    expect(filter.endDate).toEqual(new Date(2026, 5, 15, 12));
    expect(filter.showPhotos).toBe(false);
    expect(filter.showSiblings).toBe(true);
  });

  it('restores the stored choices and pulls a too long range back to five years', () => {
    const stored: Record<string, any> = {
      selectedMeetSlugs: ['rock'],
      filterFromString: new Date(2015, 0, 1).toISOString(),
      filterTillString: new Date(2026, 0, 1).toISOString(),
      showPhotos: 'true',
      showSiblings: false,
    };
    const filter = initialFilter((key) => stored[key], now);
    expect(filter.meets).toEqual(['rock']);
    expect(filter.endDate).toEqual(new Date(2020, 0, 1));
    expect(filter.showPhotos).toBe(true);
    expect(filter.showSiblings).toBe(false);
  });

  it('resets to five days back until next month', () => {
    const filter = resetFilterValues(now);
    expect(filter.startDate).toEqual(new Date(2026, 4, 10, 12));
    expect(filter.endDate).toEqual(new Date(2026, 5, 15, 12));
  });
});

describe('dates', () => {
  it('clamps to the end of a shorter month', () => {
    expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 28));
    expect(addMonths(null, 1)).toBeNull();
  });

  it('checks order, length and presence', () => {
    expect(checkDateRange(new Date(2026, 1, 1), new Date(2026, 0, 1)).warning?.message)
      .toBe('From date cannot be after To date');
    expect(checkDateRange(new Date(2015, 0, 1), new Date(2027, 0, 1)).warning)
      .toEqual({ message: 'Date range cannot exceed 5 years (selected: 12.0 years)', displayTime: 4500 });
    expect(checkDateRange(null, new Date())).toEqual({ startError: 'From date is required', endError: null });
    expect(checkDateRange(new Date(2026, 0, 1), new Date(2026, 1, 1))).toEqual({ startError: null, endError: null });
  });
});

describe('meets', () => {
  const meets = new Map<string, any>([
    ['rock', { infos: { show_attendee_infos: { 'infos-grade': true } } }],
    ['choir', { schedule_rules: [] }],
  ]);

  it('knows which meets show grades', () => {
    expect(hasKidMeet(['choir'], meets)).toBe(false);
    expect(hasKidMeet(['choir', 'rock'], meets)).toBe(true);
    expect(hasKidMeet(undefined, meets)).toBe(false);
  });

  it('describes the schedule of one selected meet only', () => {
    expect(meetScheduleHelpText(['rock', 'choir'], meets)).toBe('');
    expect(meetScheduleHelpText(['choir'], meets)).toBe('This meet does not have schedules in EventRelation');
    meets.set('hall', {
      start: new Date(2020, 0, 1).toISOString(),
      finish: new Date(2030, 0, 1).toISOString(),
      schedule_rules: [{ rule: 'Weekly', location: 'Hall', start: new Date(2026, 0, 4, 10).toISOString(), end: new Date(2026, 0, 4, 11).toISOString() }],
    });
    expect(meetScheduleHelpText(['hall'], meets, {}, 'en-US'))
      .toMatch(/^Weekly Sunday.*10:00.* ~ Sunday.*11:00.*@Hall from Wed Jan 01 2020 to Tue Jan 01 2030$/);
  });
});
