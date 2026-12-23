/** What an activity cell shows, before and after joining, leaving, pausing and resuming. */
import type { AttendeeRow, Categories, JoinResult, Meet, MeetCell, PatchResult } from './types';

const PREVIEW_CLASS = 'text-info directory-preview text-decoration-underline';
const STRIKE_CLASS = 'text-decoration-line-through';

export const previewTitle = (attendeeName: string): string => `click to see ${attendeeName} in directory preview.`;

export const canJoinOrLeave = (meet: Meet): boolean => Boolean(meet.major_character && meet.audience_editable);

export const findAttendingMeet = (row: AttendeeRow, meet: Meet) =>
  row.attendingmeets?.find((am) => am.meet_slug === meet.slug);

/** The cell as the data loaded by the grid describes it. */
export function initialMeetCell(row: AttendeeRow, meet: Meet, categories: Categories): MeetCell {
  const attendingMeet = findAttendingMeet(row, meet);
  if (!attendingMeet) return { checked: false, text: row.deathday === null ? ' -' : ' ✞✞✞' };

  const cell: MeetCell = { checked: true, text: ` ${meet.display_name}` };
  const name = row.infos.names.original;

  if (meet.infos__preview_url) {
    cell.cssClass = PREVIEW_CLASS;
    cell.role = 'button';
    cell.title = previewTitle(name);
    cell.previewUrl = meet.infos__preview_url + row.id;
    return cell;
  }

  cell.id = attendingMeet.attendingmeet_id;
  cell.category = attendingMeet.attendingmeet_category;
  cell.role = 'button';
  if (attendingMeet.attendingmeet_category === categories.paused) {
    cell.previousCategory = Number(meet.infos__active_category || categories.scheduled);
    cell.cssClass = STRIKE_CLASS;
    cell.title = `${meet.display_name} is PAUSED for ${name} ${attendingMeet.attendingmeet_note || ''}. Double click to resume`.trim();
  } else {
    cell.title = attendingMeet.attendingmeet_note || 'Double click text to pause.';
  }
  return cell;
}

/** The cell once the server accepted a "join". */
export function joinedCell(cell: MeetCell, result: JoinResult, attendeeId: string, fullName: string): MeetCell {
  const next: MeetCell = {
    ...cell,
    checked: true,
    background: undefined,
    text: ` ${result.meet__display_name}`,
    role: 'button',
  };
  if (result.preview_url) {
    next.cssClass = PREVIEW_CLASS;
    next.title = previewTitle(fullName);
    next.previewUrl = result.preview_url + attendeeId;
  } else {
    if (result.infos__note) next.title = result.infos__note;
    next.category = result.category;
    next.id = result.id;
  }
  return next;
}

/** The cell once the server accepted a "leave". */
export function leftCell(cell: MeetCell): MeetCell {
  return { checked: false, text: ' -', category: cell.category, previousCategory: cell.previousCategory };
}

/** The note offered by the pause/resume prompt: whatever follows the attendee's name in the title. */
export const pauseNote = (title: string | undefined, fullName: string): string =>
  title ? (title.split(fullName).pop() as string).trim() : '';

/** Body of the PATCH that pauses a participation, or resumes a paused one. */
export function pausePayload(cell: MeetCell, pausedCategory: number, message: string) {
  const category = cell.category === pausedCategory ? (cell.previousCategory as number) : pausedCategory;
  return message ? { category, infos: { note: message } } : { category };
}

/** The cell after that PATCH succeeded, and the sentence announcing it. */
export function patchedCell(
  cell: MeetCell,
  result: PatchResult,
  fullName: string,
  pausedCategory: number,
): { cell: MeetCell; message: string } {
  const next: MeetCell = { ...cell, previousCategory: cell.category, category: result.category, background: undefined };
  let message = `${cell.text} is resumed for ${fullName}`;
  const classes = (next.cssClass || '').split(' ').filter((c) => c && c !== STRIKE_CLASS);

  if (result.category === pausedCategory) {
    classes.push(STRIKE_CLASS);
    message = `${cell.text} is PAUSED for ${fullName} ${result.infos.note || ''}`.trim();
    next.title = message;
  } else if (result.infos.note) {
    next.title = result.infos.note;
  }
  next.cssClass = classes.join(' ') || undefined;
  return { cell: next, message };
}
