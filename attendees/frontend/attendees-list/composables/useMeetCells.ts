/** The activity cells: what each shows, and the join/leave and pause/resume requests behind them. */
import { reactive } from 'vue';
import notify from 'devextreme/ui/notify';
import { HttpError, request } from '../../shared/http';
import { initialMeetCell, joinedCell, leftCell, patchedCell, pauseNote, pausePayload } from '../meetCell';
import type { AttendeeRow, Categories, JoinResult, Meet, MeetCell, PatchResult } from '../types';

const REQUEST_TIMEOUT = 10000;

export interface MeetCellsOptions {
  categories: Categories;
  defaultAttendingmeetsEndpoint: string;
  attendingmeetsUrl: string;
  findRow: (attendeeId: string) => AttendeeRow | undefined;
  findMeet: (slug: string) => Meet | undefined;
  /** The grid's "Fetching..." panel. */
  setBusy: (busy: boolean) => void;
}

const toast = (message: string, type: 'success' | 'error', displayTime: number) =>
  notify({ message, position: { my: 'center', at: 'center', of: window } }, type, displayTime);

const keyOf = (attendeeId: string, slug: string) => `${attendeeId}/${slug}`;

/**
 * A login page (an expired session) also answers 200; only the JSON that was asked for counts as done.
 * The jQuery page got this from `dataType: 'json'`.
 */
function expectObject<T>(result: T): T {
  if (result === null || typeof result !== 'object') throw new Error('unexpected response from the server');
  return result;
}

export function useMeetCells(options: MeetCellsOptions) {
  // Only cells that were acted on; the others are read straight from the loaded row. Keyed by the row object,
  // so rows fetched anew start clean, while loads that leave the screen alone (an export) change nothing.
  const changed = reactive(new WeakMap<AttendeeRow, Record<string, MeetCell>>());
  const pending = reactive(new Set<string>());

  const cellFor = (row: AttendeeRow, meet: Meet): MeetCell =>
    changed.get(row)?.[meet.slug] ?? initialMeetCell(row, meet, options.categories);

  const show = (row: AttendeeRow, meet: Meet, cell: MeetCell) => changed.set(row, { ...changed.get(row), [meet.slug]: cell });

  const isPending = (row: AttendeeRow, meet: Meet) => pending.has(keyOf(row.id, meet.slug));

  /**
   * The checkbox has already flipped when this runs. It carries the meet slug as its value and the attendee
   * in `data-attendee-id`.
   */
  async function joinOrLeave(checkbox: HTMLInputElement) {
    const attendeeId = checkbox.dataset.attendeeId as string;
    const row = options.findRow(attendeeId);
    const meet = options.findMeet(checkbox.value);
    if (!row || !meet) return;

    const fullName = row.infos.names.original;
    const action = checkbox.checked ? 'join' : 'leave';
    if (!confirm(`Are you sure to let ${fullName} ${action} the activity?`)) {
      checkbox.checked = !checkbox.checked;
      return;
    }

    const key = keyOf(attendeeId, meet.slug);
    pending.add(key);
    options.setBusy(true);
    try {
      const result = expectObject(
        await request<JoinResult>(options.defaultAttendingmeetsEndpoint, {
          method: 'PUT',
          data: { meet: meet.slug, action },
          headers: { 'X-Target-Attendee-Id': attendeeId },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT),
        }),
      );
      const cell = cellFor(row, meet);
      show(row, meet, action === 'join' ? joinedCell(cell, result, attendeeId, fullName) : leftCell(cell));
      toast(`${fullName} ${action} ${result.meet__display_name} successfully.`, 'success', 2000);
    } catch (error: any) {
      checkbox.checked = !checkbox.checked;
      toast(`${fullName} ${action} meet failed: ${error?.body?.error || error?.message || error}`, 'error', 3000);
    } finally {
      pending.delete(key);
      options.setBusy(false);
    }
  }

  /** Double click on a participation: ask for a note, then pause it, or resume a paused one. */
  async function pauseOrResume(row: AttendeeRow, meet: Meet) {
    const cell = cellFor(row, meet);
    const fullName = row.infos.names.original;

    show(row, meet, { ...cell, background: 'Green' });
    const message = prompt(`Pause/Resume the activity for ${fullName} ? Add optional note:`, pauseNote(cell.title, fullName));
    if (!cell.category || message === null) {
      show(row, meet, { ...cell, background: undefined });
      return;
    }

    try {
      const result = expectObject(
        await request<PatchResult>(`${options.attendingmeetsUrl}${cell.id}/`, {
          method: 'PATCH',
          json: pausePayload(cell, options.categories.paused, message),
          headers: { 'X-Target-Attendee-Id': row.id },
        }),
      );
      const patched = patchedCell(cell, result, fullName, options.categories.paused);
      show(row, meet, patched.cell);
      toast(patched.message, 'success', 2000);
    } catch (error: any) {
      console.log(`Updating AttendingMeet ${cell.id} error: `, error);
      show(row, meet, { ...cell, background: 'Red' });
      let reason = `error: ${error}`;
      if (error instanceof HttpError) {
        const detail = error.body && typeof error.body === 'object' ? `: ${JSON.stringify(error.body)}` : '';
        reason = `${error.status} error${detail}`;
      }
      toast(`Updating ${fullName} attendingmeet failed with ${reason}`, 'error', 3000);
    }
  }

  return { cellFor, isPending, joinOrLeave, pauseOrResume };
}
