import { describe, expect, it } from 'vitest';
import { defaultGatheringValue, formatGatheringOption, gatheringOptionValue, getUpcomingOrOngoingGathering } from './gatherings';

const now = new Date(2026, 11, 23, 10, 0).getTime(); // a Wednesday
const g = (id: number | null, day: number, hour = 9, extra = {}) => ({
  id,
  start: new Date(2026, 11, day, hour, 15).toISOString(),
  finish: new Date(2026, 11, day, hour + 2, 15).toISOString(),
  ...extra,
});

describe('gathering choice', () => {
  const lastSunday = g(48, 20);
  const nextSunday = g(null, 27);

  it('prefers the ongoing, then the next, then the latest past gathering', () => {
    const ongoing = g(1, 23);
    expect(getUpcomingOrOngoingGathering([lastSunday, ongoing, nextSunday], now)).toBe(ongoing);
    expect(getUpcomingOrOngoingGathering([lastSunday, nextSunday], now)).toBe(nextSunday);
    expect(getUpcomingOrOngoingGathering([g(47, 13), lastSunday], now)).toBe(lastSunday);
    expect(getUpcomingOrOngoingGathering([], now)).toBeNull();
  });

  it('preselects an existing gathering over a later one not created yet', () => {
    expect(defaultGatheringValue([g(47, 13), lastSunday], [lastSunday, nextSunday], now)).toBe('48');
  });

  it('falls back to all gatherings when none exists or the existing one is not listed', () => {
    const value = `start_${nextSunday.start}`;
    expect(defaultGatheringValue([], [nextSunday], now)).toBe(value);
    expect(defaultGatheringValue([lastSunday], [nextSunday], now)).toBe(value);
    expect(defaultGatheringValue([], [], now)).toBeNull();
  });

  it('keys options by id, else start', () => {
    expect(gatheringOptionValue(lastSunday)).toBe('48');
    expect(gatheringOptionValue(nextSunday)).toBe(`start_${nextSunday.start}`);
    expect(gatheringOptionValue({ id: null })).toBeNull();
  });

  it('labels a gathering with its local date and its own name', () => {
    expect(formatGatheringOption(g(1, 6, 9, { display_name: 'Retreat' }))).toBe('2026-12-06 (Sun) 09:15 - Retreat');
    expect(formatGatheringOption(g(null, 27, 9, { meet_display_name: 'The Rock' }))).toBe('2026-12-27 (Sun) 09:15');
    expect(formatGatheringOption({ id: 7, display_name: 'Camp' })).toBe('Camp');
    expect(formatGatheringOption({ id: 7 })).toBe('Gathering #7');
  });
});
