/** Meet schedules and filter dates, as the attendance pages' filter forms show and send them. */

/** Django Schedule rule name -> `toLocaleString` options. Unlisted rules print the full date and time. */
export const TIME_RULE_FORMATS: Record<string, Intl.DateTimeFormatOptions> = {
  Weekly: { weekday: 'long', hour: 'numeric', minute: 'numeric' },
};

export const NO_SCHEDULE_TEXT = 'This meet does not have schedules in EventRelation';

export interface ScheduleRule {
  rule?: string;
  start?: string;
  end?: string;
  location?: string;
}

export interface MeetSchedule {
  meetStart?: string;
  meetFinish?: string;
  rules?: ScheduleRule[];
  assembly?: number;
}

export interface ScheduleDescription {
  /** The help text under the meet selector. */
  text: string;
  /** How many rules the meet has, 0 when none of them is a real rule. */
  ruleCount: number;
  /** Minutes of the last real rule. */
  lastDuration: number;
}

export function describeSchedules(schedule: MeetSchedule, language: string = navigator.language): ScheduleDescription {
  const rules = schedule.rules || [];
  let ruleCount = 0;
  let lastDuration = 0;
  if (!rules.length) return { text: NO_SCHEDULE_TEXT, ruleCount, lastDuration };

  const texts = rules.map((timeRule) => {
    if (!timeRule.rule) return NO_SCHEDULE_TEXT;
    ruleCount = rules.length;
    const format = TIME_RULE_FORMATS[timeRule.rule];
    const start = new Date(timeRule.start as string);
    const end = new Date(timeRule.end as string);
    lastDuration = (end.getTime() - start.getTime()) / 60000;
    return `${timeRule.rule} ${start.toLocaleString(language, format)} ~ ${end.toLocaleString(language, format)}@${timeRule.location}`;
  });
  const from = new Date(schedule.meetStart as string).toDateString();
  const to = new Date(schedule.meetFinish as string).toDateString();
  return { text: `${texts.join(', ')} from ${from} to ${to}`, ruleCount, lastDuration };
}

/**
 * The timestamp a filter date box sends. The boxes show minutes, and the query has always been built
 * from what they show, so seconds are dropped. An empty box sends nothing.
 */
export function filterIso(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return new Date(Math.floor(date.getTime() / 60000) * 60000).toISOString();
}

/** dxForm rule: "Till" must be later than "From". An empty side passes, to allow searching everything. */
export function tillAfterFrom(from: Date | null | undefined, till: Date | null | undefined): boolean {
  return from && till ? till > from : true;
}

export const dateOrderRule = (check: (value: Date | null) => boolean) => ({
  reevaluate: true,
  type: 'custom' as const,
  message: 'filter date "Till" is earlier than "From"',
  validationCallback: (e: { value: Date | null }) => check(e.value),
});

/** dxForm's help text is fixed at render; changing the item option would rebuild the editor and lose its value. */
export function setHelpText(form: Element | null | undefined, itemClass: string, text: string): void {
  const help = form?.querySelector(`.${itemClass} .dx-field-item-help-text`);
  if (help) help.textContent = text;
}
