/**
 * The grid's click-to-edit values (team, character, school grade): their choices and saving them.
 * A successful save updates the row object; the caller re-renders it.
 */
import notify from 'devextreme/ui/notify';
import { Endpoints } from '../types';
import { loadGradeConverter, sharedGradeConverter, WARNING_NOTIFY_TIME } from './useLookups';

export interface Choice {
  id: number | string | null;
  display_name?: string;
  label?: string;
}

export type AttendingMeetField = 'team' | 'character';

const csrfToken = (): string =>
  (document.querySelector('[name=csrfmiddlewaretoken]') as HTMLInputElement | null)?.value || '';

const patch = async (url: string, attendeeId: any, body: unknown, failure: string) => {
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrfToken(),
      'X-Target-Attendee-Id': String(attendeeId),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const errJson = await response.json().catch(() => ({}));
    throw new Error(errJson.detail || errJson.error || failure);
  }
};

const joinedNames = (row: any, key: string): string =>
  (row.attendingmeets || []).map((am: any) => am[key]).filter(Boolean).join(', ');

export function useInlineEdits(endpoints: Endpoints) {
  const cache: Record<AttendingMeetField, Record<string, Choice[]>> = { team: {}, character: {} };

  /** Teams (with "(None)") or characters of one meet, fetched once. */
  const choicesForMeet = async (field: AttendingMeetField, meetId: any): Promise<Choice[]> => {
    if (cache[field][meetId]) return cache[field][meetId];
    const none = field === 'team' ? [{ id: null, display_name: '(None)' }] : [];
    try {
      const url = field === 'team'
        ? `${endpoints.teams}?meets[]=${meetId}`
        : `${endpoints.characters}?meetIds[]=${meetId}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch ${field}s`);
      const data = await res.json();
      const list = (data.data || data.results || data || []).map((c: any) => ({ id: c.id, display_name: c.display_name }));
      cache[field][meetId] = [...none, ...list];
      return cache[field][meetId];
    } catch (err) {
      console.error(`Failed to load ${field}s for meet`, meetId, err);
      return none;
    }
  };

  const gradeChoices = (): Choice[] => {
    loadGradeConverter();
    return [{ id: null, label: '(None)' }, ...(sharedGradeConverter as Choice[])];
  };

  const saveAttendingMeetField = async (row: any, am: any, field: AttendingMeetField, value: any, choices: Choice[]): Promise<boolean> => {
    try {
      const base = endpoints.attendingmeets.endsWith('/') ? endpoints.attendingmeets : `${endpoints.attendingmeets}/`;
      await patch(`${base}${am.attendingmeet_id}/`, row.attendee_id, { [field]: value }, `Failed to update ${field}`);

      const selected = choices.find((item) => item.id === value);
      const name = selected ? selected.display_name : (value ? String(value) : null);
      if (field === 'team') {
        am.team_id = value;
        am.team_name = name === '(None)' ? null : name;
        row.team__display_name = joinedNames(row, 'team_name');
      } else {
        am.character_id = value;
        am.character_name = name;
        row.character__display_name = joinedNames(row, 'character_name');
      }
      notify(`${field === 'team' ? 'Team' : 'Character'} updated successfully`, 'success', 2000);
      return true;
    } catch (err: any) {
      console.error('Error patching ' + field, err);
      notify('Update failed: ' + err.message, 'error', WARNING_NOTIFY_TIME);
      return false;
    }
  };

  const saveGrade = async (row: any, value: any): Promise<boolean> => {
    try {
      const grade = value !== null && value !== undefined ? Number(value) : null;
      await patch(
        `/persons/api/datagrid_data_attendee/${row.attendee_id}/`,
        row.attendee_id,
        { infos: { fixed: { grade } } },
        'Failed to update grade',
      );
      row.grade = grade;
      notify('Grade updated successfully', 'success', 2000);
      return true;
    } catch (err: any) {
      console.error('Error patching grade', err);
      notify('Update failed: ' + err.message, 'error', WARNING_NOTIFY_TIME);
      return false;
    }
  };

  return { choicesForMeet, gradeChoices, saveAttendingMeetField, saveGrade };
}
