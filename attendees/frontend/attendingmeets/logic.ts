/** The page's decisions, free of widgets and of the DOM. */
import type { MeetRules, TagGroup } from './types';

export const DEFAULT_MEET_HELP = "Can't show schedules when multiple selected. Select single one to view its schedules";
export const NO_SCHEDULE_HELP = 'This meet does not have schedules in EventRelation';

/** Django schedule rule name -> toLocaleString options. */
const TIME_RULES: Record<string, Intl.DateTimeFormatOptions> = {
  Weekly: { weekday: 'long', hour: 'numeric', minute: 'numeric' },
};

/** The date boxes show minutes, and the legacy page sent what they showed. */
export function toMinute(date: Date): Date {
  const minute = new Date(date);
  minute.setSeconds(0, 0);
  return minute;
}

/** A filter date as a query value; a cleared box sends an empty one. */
export const queryDate = (date: Date | null | undefined): string | null => (date ? toMinute(date).toISOString() : null);

/** The stored "From", or an hour ago. */
export function initialFrom(stored: string | null | undefined, now = new Date()): Date {
  return new Date(stored || new Date(now).setHours(now.getHours() - 1));
}

/** The stored "Till", or a month from now. */
export function initialTill(stored: string | null | undefined, now = new Date()): Date {
  return new Date(stored || new Date(now).setMonth(now.getMonth() + 1));
}

/** "From" is valid unless both dates are set and "Till" is not after it. */
export const fromIsValid = (from: Date | null | undefined, till: Date | null | undefined): boolean =>
  from && till ? toMinute(till) > from : true;

/** "Till" is valid unless both dates are set and "From" is not before it. */
export const tillIsValid = (till: Date | null | undefined, from: Date | null | undefined): boolean =>
  till && from ? toMinute(from) < till : true;

/** Every slug a grouped tag box offers. */
export const allSlugs = (groups: TagGroup[]): string[] =>
  groups.flatMap((group) => (group.items ? group.items.map((item) => item.slug) : [group.slug as string]));

/** Schedule and defaults of every meet in a load of the meet filter, added to what is known. */
export function addMeetRules(known: MeetRules, groups: TagGroup[]): MeetRules {
  const rules = { ...known };
  groups.forEach((group) => {
    (group.items || []).forEach((meet: any) => {
      rules[meet.slug] = {
        meetStart: meet.start,
        meetFinish: meet.finish,
        rules: meet.schedule_rules,
        character: meet.major_character,
        assembly: meet.assembly,
        id: meet.id,
        name: meet.display_name,
        defaultTillInWeeks: meet.infos?.['default_attendingmeet_in_weeks'],
      };
    });
  });
  return rules;
}

/** The assemblies of the chosen meets, which narrow the characters offered. */
export function assembliesOf(slugs: string[], rules: MeetRules): number[] {
  return Array.from(new Set(slugs.filter((slug) => rules[slug]).map((slug) => rules[slug].assembly)));
}

/** The line under the meet filter: the schedules of the one chosen meet. */
export function meetHelpText(slugs: string[], rules: MeetRules, language?: string): string {
  if (slugs.length !== 1) return DEFAULT_MEET_HELP;
  const meet = rules[slugs[0]];
  if (!meet?.rules?.length) return NO_SCHEDULE_HELP;
  const schedules = meet.rules.map((timeRule) => {
    if (!timeRule.rule) return NO_SCHEDULE_HELP;
    const options = TIME_RULES[timeRule.rule];
    const start = new Date(timeRule.start).toLocaleString(language, options);
    const end = new Date(timeRule.end).toLocaleString(language, options);
    return `${timeRule.rule} ${start} ~ ${end}@${timeRule.location}`;
  });
  return `${schedules.join(', ')} from ${new Date(meet.meetStart).toDateString()} to ${new Date(meet.meetFinish).toDateString()}`;
}

/** The "+ Attendee" link: with exactly one meet chosen, the new person joins it. */
export function newAttendeeHref(slugs: string[], rules: MeetRules): string {
  const params: Record<string, string> = { familyName: 'without' };
  const meet = slugs.length === 1 ? rules[slugs[0]] : undefined;
  if (meet) {
    params.joinMeetId = String(meet.id);
    params.joinMeetName = meet.name;
  }
  return '/persons/attendee/new?' + new URLSearchParams(params).toString();
}

/** The finish a new enrollment gets from a meet (the legacy arithmetic, kept as it was). */
export const finishAfter = (weeks: number, now = new Date()): Date =>
  new Date(new Date(now).setDate(now.getDate() * 7 + weeks));

/** What "add a row" starts with. */
export function newRow(data: Record<string, any>, slugs: string[], rules: MeetRules, now = new Date()) {
  data.start = new Date(now);
  data.category = 1; // scheduled
  const meet = slugs.length === 1 ? rules[slugs[0]] : undefined;
  if (!meet) return data;
  data.meet__assembly = meet.assembly;
  data.assembly = meet.assembly;
  data.meet = meet.id;
  if (meet.character) data.character = meet.character;
  if (meet.defaultTillInWeeks) data.finish = finishAfter(meet.defaultTillInWeeks, now);
  return data;
}

/** Choosing a meet in the editor fills the blanks it can. `meetData`: id -> [major character, default weeks]. */
export function setMeetValue(
  meetData: Record<string, [number | null | undefined, number | null | undefined]>,
  newData: Record<string, any>,
  value: number,
  currentData: Record<string, any>,
) {
  newData.meet = value;
  newData.team = null;
  const [majorCharacter, tillInWeeks] = meetData[value] || [];
  if (majorCharacter && !currentData.character) newData.character = majorCharacter;
  if (!currentData.finish) newData.finish = finishAfter(tillInWeeks || 99999);
}

/** Choosing another assembly empties what belonged to the old one. */
export function setAssemblyValue(newData: Record<string, any>, value: number) {
  newData.assembly = value;
  newData.meet__assembly = value;
  newData.meet = null;
  newData.character = null;
  newData.team = null;
}

/** 21.2 left an empty value's cell empty in the Excel file; exceljs would store an empty text in it. */
export function blankEmptyCell({ excelCell }: { excelCell?: { value?: unknown } }) {
  if (excelCell && excelCell.value === '') excelCell.value = null;
}

/** Two ticked rows that belong to two people. */
export function peopleToMerge(rows: { attendee_id: string }[]): [string, string] | null {
  const people = Array.from(new Set(rows.map((row) => row.attendee_id)));
  return rows.length === 2 && people.length === 2 ? [people[0], people[1]] : null;
}
