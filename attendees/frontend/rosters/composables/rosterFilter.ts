/**
 * Pure rules of the rosters filter: restoring it from sessionStorage, checking the date range, which
 * meets show grades and siblings, and the schedule text under the meet picker.
 */
import { FilterState } from '../types';

export const MAX_DATE_RANGE_YEARS = 5;
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

export const isValidDate = (date: any): boolean => !!date && !isNaN(new Date(date).getTime());

export const addYears = (date: any, years: number): Date | null => {
  if (!isValidDate(date)) return null;
  const d = new Date(date);
  d.setFullYear(d.getFullYear() + years);
  return d;
};

/** Adds months, clamping to the last day when the target month is shorter. */
export const addMonths = (date: any, months: number): Date | null => {
  if (!isValidDate(date)) return null;
  const d = new Date(date);
  const day = d.getDate();
  d.setMonth(d.getMonth() + months);
  if (d.getDate() !== day) d.setDate(0);
  return d;
};

const isTrue = (value: unknown) => value === true || value === 'true';

/**
 * The filter a page load starts with: what sessionStorage remembers, else the last three months to
 * next month; an end more than five years after the start is pulled back.
 */
export const initialFilter = (read: (key: string) => any, now: Date = new Date()): FilterState => {
  const meets = read('selectedMeetSlugs');
  const from = read('filterFromString');
  const till = read('filterTillString');
  const showSiblings = read('showSiblings');

  let startDate = new Date(new Date(now).setMonth(now.getMonth() - 3));
  let endDate = new Date(new Date(now).setMonth(now.getMonth() + 1));
  if (from && isValidDate(from)) startDate = new Date(from);
  if (till && isValidDate(till)) endDate = new Date(till);
  const latestEnd = addYears(startDate, MAX_DATE_RANGE_YEARS);
  if (latestEnd && endDate > latestEnd) endDate = latestEnd;

  return {
    meets: Array.isArray(meets) ? meets : [],
    startDate,
    endDate,
    showPhotos: isTrue(read('showPhotos')),
    showSiblings: showSiblings === undefined || showSiblings === null ? true : isTrue(showSiblings),
  };
};

/** The filter after "reset all settings". */
export const resetFilterValues = (now: Date = new Date()): Required<Pick<FilterState, 'meets' | 'startDate' | 'endDate' | 'showPhotos' | 'showSiblings'>> => ({
  meets: [],
  startDate: new Date(new Date(now).setDate(now.getDate() - 5)),
  endDate: new Date(new Date(now).setMonth(now.getMonth() + 1)),
  showPhotos: false,
  showSiblings: true,
});

export const rangeTooLongMessage = (start: any, end: any): string | null => {
  const diff = new Date(end).getTime() - new Date(start).getTime();
  if (diff <= MAX_DATE_RANGE_YEARS * YEAR_MS) return null;
  return `Date range cannot exceed 5 years (selected: ${(diff / YEAR_MS).toFixed(1)} years)`;
};

export interface DateRangeCheck {
  /** a warning toast; the editors are marked invalid and nothing reloads */
  warning?: { message: string; displayTime: number };
  startError: string | null;
  endError: string | null;
}

export const checkDateRange = (start: any, end: any): DateRangeCheck => {
  if (isValidDate(start) && isValidDate(end)) {
    if (new Date(end).getTime() < new Date(start).getTime()) {
      const message = 'From date cannot be after To date';
      return { warning: { message, displayTime: 4000 }, startError: message, endError: message };
    }
    const tooLong = rangeTooLongMessage(start, end);
    if (tooLong) {
      return { warning: { message: tooLong, displayTime: 4500 }, startError: tooLong, endError: tooLong };
    }
    return { startError: null, endError: null };
  }
  return {
    startError: isValidDate(start) ? null : 'From date is required',
    endError: isValidDate(end) ? null : 'To date is required',
  };
};

/** Grade column and Siblings checkbox are for meets whose settings show the school grade. */
export const hasKidMeet = (slugs: Array<string | number> | undefined, meets: Map<string | number, any>): boolean =>
  (slugs || []).some((slug) => {
    const m = meets.get(slug) || meets.get(String(slug));
    const showInfos = m?.show_attendee_infos || m?.infos?.show_attendee_infos || {};
    return Boolean(showInfos['infos-grade'] || showInfos['grade']);
  });

const NO_SCHEDULE_TEXT = 'This meet does not have schedules in EventRelation';

/** Schedule rules of the one selected meet, e.g. "WEEKLY Sunday 10:00 AM ~ Sunday 11:00 AM@Hall from ... to ..." */
export const meetScheduleHelpText = (
  selected: string[] | undefined,
  meets: Map<string | number, any>,
  timeRules: Record<string, Intl.DateTimeFormatOptions> = {},
  language?: string,
): string => {
  if (!selected || selected.length !== 1) return '';
  const meet = meets.get(selected[0]);
  if (!meet) return '';
  const rules = meet.schedule_rules || [];
  if (!rules.length) return NO_SCHEDULE_TEXT;

  const texts = rules.map((timeRule: any) => {
    if (!timeRule || !timeRule.rule) return NO_SCHEDULE_TEXT;
    const options = timeRules[timeRule.rule] || { weekday: 'long', hour: 'numeric', minute: 'numeric' };
    const format = (value: any) => (isValidDate(value) ? new Date(value).toLocaleString(language, options) : '');
    const location = timeRule.location ? `@${timeRule.location}` : '';
    return `${timeRule.rule} ${format(timeRule.start)} ~ ${format(timeRule.end)}${location}`;
  });

  const from = meet.start ? new Date(meet.start).toDateString() : '';
  const to = meet.finish ? new Date(meet.finish).toDateString() : '';
  return texts.join(', ') + (from && to ? ` from ${from} to ${to}` : '');
};
