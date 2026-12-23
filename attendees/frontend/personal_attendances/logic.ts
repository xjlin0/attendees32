/** Decisions of the personal schedule page, apart from its widgets. */
import { filterIso } from '../shared/attendanceSchedule';

/** Every meet slug of a grouped meet list (groups carry `items`). */
export const allMeetSlugs = (items: any[] = []): string[] =>
  items.flatMap((group) => ('items' in group ? group.items.map((meet: any) => meet.slug) : group.slug));

export interface GenerateState {
  /** Rules of the single selected meet, 0 when unknown. */
  ruleCount: number;
  editing: boolean;
  from: Date | null;
  till: Date | null;
  meets: string[] | null;
  /** Runs the filter form's validation; only asked once the cheaper conditions hold. */
  formValid: () => boolean;
}

export const readyToGenerate = ({ ruleCount, editing, from, till, meets, formValid }: GenerateState): boolean =>
  !!(ruleCount && editing && formValid() && till && (from ? till > from : true) && meets && meets.length === 1);

export function generateParams(attendee: string, from: Date | null, till: Date | null) {
  return { attendee, begin: filterIso(from) || new Date().toISOString(), end: filterIso(till) };
}

export function popupTitle(name: string | undefined, editing: boolean): string {
  return editing
    ? `Editing attendance: ${name}`
    : `Read only Info: ${name || ''} (enable editing for modifications)`;
}

export const batchMessage = (result: any): string =>
  `Batch processed, ${result.gathering_created} gatherings and ${result.attendance_created} attendances successfully created between ` +
  `${new Date(result.begin).toLocaleString()} & ${new Date(result.end).toLocaleString()}`;
