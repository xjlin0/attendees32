/**
 * Pure logic shared by the Gatherings and Attendances pages: the date window, the meets grouped
 * by assembly, the schedule text of a chosen meet and the query strings jQuery used to build.
 */
import { isNotEmpty } from './utilities';
import { HttpError } from './http';

export interface ScheduleRule {
  rule?: string | null;
  start: string;
  end: string;
  location?: string | null;
}

export interface Meet {
  id: number;
  slug: string;
  display_name: string;
  assembly: number;
  start: string;
  finish: string;
  major_character?: number | null;
  schedule_rules?: ScheduleRule[] | null;
}

/** `?grouping=assembly_name` returns one group per assembly. */
export interface Group<T> {
  key: string;
  items: T[];
}

export const NO_SCHEDULE_TEXT = 'This meet does not have schedules in EventRelation';

/** Django schedule rule name -> `toLocaleString` options. Other rules use the default format. */
const TIME_RULES: Record<string, Intl.DateTimeFormatOptions> = {
  Weekly: { weekday: 'long', hour: 'numeric', minute: 'numeric' },
};

export const defaultFrom = (now = new Date()): Date => new Date(new Date(now).setHours(now.getHours() - 1));
export const defaultTill = (now = new Date()): Date => new Date(new Date(now).setMonth(now.getMonth() + 1));

/** The date boxes show minutes, and the queries were always built from the text shown. */
export const toMinute = (date: Date): Date => new Date(new Date(date).setSeconds(0, 0));
export const toQueryDate = (date: Date | null | undefined): string | null =>
  date ? toMinute(date).toISOString() : null;

/** "From" must be earlier than "Till"; either may be empty to see all records. */
export const isWindowValid = (from: Date | null | undefined, till: Date | null | undefined): boolean =>
  from && till ? toMinute(till) > toMinute(from) : true;

export const groupedSlugs = (groups: Array<Group<{ slug: string }>> | undefined): string[] =>
  (groups || []).flatMap((group) => group.items.map((item) => item.slug));

/** True when every tag on offer is selected (and there is at least one). */
export const allGroupedSelected = (
  groups: Array<Group<{ slug: string }>> | undefined,
  selected: string[] | null | undefined,
): boolean => {
  const all = groupedSlugs(groups).sort();
  const chosen = [...(selected || [])].sort();
  return chosen.length > 0 && chosen.length === all.length && chosen.every((slug, i) => slug === all[i]);
};

/** The help text under the meets box, plus the duration (minutes) of the meet's last schedule rule. */
export function describeSchedule(meet: Meet, locale?: string): { ruleCount: number; duration: number; text: string } {
  const rules = meet.schedule_rules;
  if (!rules || !rules.length) return { ruleCount: 0, duration: 0, text: NO_SCHEDULE_TEXT };

  let ruleCount = 0;
  let duration = 0;
  const texts = rules.map((rule) => {
    if (!rule.rule) return NO_SCHEDULE_TEXT;
    ruleCount = rules.length;
    const options = TIME_RULES[rule.rule];
    const start = new Date(rule.start);
    const end = new Date(rule.end);
    duration = (end.getTime() - start.getTime()) / 60000;
    return `${rule.rule} ${start.toLocaleString(locale, options)} ~ ${end.toLocaleString(locale, options)}@${rule.location}`;
  });
  const text = `${texts.join(', ')} from ${new Date(meet.start).toDateString()} to ${new Date(meet.finish).toDateString()}`;
  return { ruleCount, duration, text };
}

/** The end time a new gathering gets: its meet's first rule length, or 90 minutes. */
export function defaultFinish(start: Date | string, meet: Pick<Meet, 'schedule_rules'>): Date {
  const rule = meet.schedule_rules?.[0];
  const length = (rule && new Date(rule.end).getTime() - new Date(rule.start).getTime()) || 90 * 60000;
  return new Date(new Date(start).getTime() + length);
}

const LOAD_KEYS = [
  'skip',
  'take',
  'requireTotalCount',
  'requireGroupCount',
  'sort',
  'filter',
  'totalSummary',
  'group',
  'groupSummary',
];

/** Copy the DevExtreme load options that have a value into the query, JSON encoded. */
export function addLoadOptions(
  args: Record<string, any>,
  loadOptions: Record<string, any>,
  keys: string[] = LOAD_KEYS,
): Record<string, any> {
  keys.forEach((key) => {
    if (key in loadOptions && isNotEmpty(loadOptions[key])) args[key] = JSON.stringify(loadOptions[key]);
  });
  return args;
}

/**
 * jQuery sends `name[]=a&name[]=b` for a list and `name[]=a` for a single value. `request()` adds the
 * brackets to lists itself, so a list goes under the bare name and a single value under `name[]`.
 */
export function setList(params: Record<string, any>, name: string, value: unknown): void {
  if (Array.isArray(value)) params[name] = value;
  else params[`${name}[]`] = value;
}

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/** What a grid showed for a failed jQuery request: the status text. */
export const toStoreError = (error: unknown): Error =>
  error instanceof HttpError ? new Error(STATUS_TEXT[error.status] || `HTTP ${error.status}`) : (error as Error);

/** jQuery's `xhr.responseText`. */
export const responseText = (error: unknown): string => {
  if (!(error instanceof HttpError)) return (error as Error)?.message || '';
  return typeof error.body === 'string' ? error.body : JSON.stringify(error.body);
};
