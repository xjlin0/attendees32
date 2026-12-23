/**
 * The parts of the attendance statistics page that do not need a widget.
 */
import { filterDevExtremeArgs } from '../shared/utilities';

export const DEFAULT_MEET_HELP =
  "Can't show schedules when multiple selected. Select single one to view its schedules. Please notice that certain ones have NO attendances purposely";

export const NO_RULE_TEXT = 'This meet does not have schedules in EventRelation';

/** The category chosen when the page opens, and after a reset. */
export const DEFAULT_CATEGORY_IDS = [9];

/** Django Schedule rule name -> `toLocaleString` options. Other rules print the full date and time. */
const TIME_RULES: Record<string, Intl.DateTimeFormatOptions> = {
  Weekly: { weekday: 'long', hour: 'numeric', minute: 'numeric' },
};

export interface ScheduleRule {
  rule: string | null;
  start: string;
  end: string;
  location: string;
}

export interface MeetRule {
  meetStart: string;
  meetFinish: string;
  rules: ScheduleRule[];
  assembly: number;
}

export type MeetRules = Record<string, MeetRule>;

/** The meets endpoint answers grouped by assembly: `[{key, items: [meet]}]`. */
export function collectMeetRules(groups: any[]): MeetRules {
  const rules: MeetRules = {};
  groups.forEach((assembly) => {
    assembly.items.forEach((meet: any) => {
      rules[meet.slug] = {
        meetStart: meet.start,
        meetFinish: meet.finish,
        rules: meet.schedule_rules,
        assembly: meet.assembly,
      };
    });
  });
  return rules;
}

/** The help text under the meets box when exactly one meet is chosen. */
export function scheduleHelpText(meet: MeetRule, language?: string): string {
  if (!meet.rules || !meet.rules.length) return NO_RULE_TEXT;
  const texts = meet.rules.map((timeRule) => {
    if (!timeRule.rule) return NO_RULE_TEXT;
    const format = TIME_RULES[timeRule.rule];
    const start = new Date(timeRule.start).toLocaleString(language, format);
    const end = new Date(timeRule.end).toLocaleString(language, format);
    return `${timeRule.rule} ${start} ~ ${end}@${timeRule.location}`;
  });
  return `${texts.join(', ')} from ${new Date(meet.meetStart).toDateString()} to ${new Date(meet.meetFinish).toDateString()}`;
}

/** The assemblies of the chosen meets, to narrow down the characters. */
export function assembliesOfMeets(rules: MeetRules, meetSlugs: string[] | null | undefined): number[] {
  return Array.from(new Set((meetSlugs || []).filter((slug) => rules[slug]).map((slug) => rules[slug].assembly)));
}

/** Same members in any order. Undefined when either side is not an array. */
export function sameSelection(a: unknown, b: unknown): boolean | undefined {
  if (!Array.isArray(a) || !Array.isArray(b)) return undefined;
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

/** Every slug of a tag box whose items are grouped by assembly. */
export function groupedSlugs(items: any[]): any[] {
  return items.flatMap((group) => ('items' in group ? group.items.map((item: any) => item.slug) : group.slug));
}

/** Sets a grouped tag box to `values`, or to everything it lists when `values` is not given. */
export function selectTags(tagBox: any, values?: any[]): void {
  if (!tagBox) return;
  tagBox.option('value', values === undefined ? groupedSlugs(tagBox.option('items') || []) : values);
}

/** The date boxes show minutes, and queries have always been made with what they show. */
export function toMinute(date: Date | null | undefined): Date | null {
  if (!date) return null;
  const truncated = new Date(date);
  truncated.setSeconds(0, 0);
  return truncated;
}

export const toMinuteISO = (date: Date | null | undefined): string | null => toMinute(date)?.toISOString() ?? null;

/** An empty date is allowed, so that all records can be checked. */
export function isFromValid(from: Date | null | undefined, till: Date | null | undefined): boolean {
  const limit = toMinute(till);
  return from && limit ? limit > from : true;
}

export function isTillValid(till: Date | null | undefined, from: Date | null | undefined): boolean {
  const limit = toMinute(from);
  return till && limit ? limit < till : true;
}

export const defaultFrom = (now = new Date()): Date => new Date(new Date(now).setHours(now.getHours() - 1));

export const defaultTill = (now = new Date()): Date => new Date(new Date(now).setMonth(now.getMonth() + 1));

export interface Selection {
  meets: string[];
  characters: string[];
  categories: number[];
  teams: string[];
  from: Date | null;
  till: Date | null;
}

/** The stats query, or null while there is no meet or no category to count. */
export function statsParams(selection: Selection, loadOptions: any): Record<string, any> | null {
  const { meets, categories, characters, teams, from, till } = selection;
  if (!meets?.length || !categories?.length) return null;
  const params: Record<string, any> = {
    meets,
    categories,
    take: 9999,
    start: toMinuteISO(from),
    finish: toMinuteISO(till),
  };
  if (characters?.length) params.characters = characters;
  if (teams?.length) params.teams = teams;
  return filterDevExtremeArgs(loadOptions, params);
}
