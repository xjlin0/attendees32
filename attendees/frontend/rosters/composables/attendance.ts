/**
 * Pure attendance rules of the rosters grid: which record a cell shows, what the buttons say and what the
 * attendance API is sent. No DOM and no requests here.
 */
import { AttendanceRecord, AttendingMeet, Gathering } from '../types';

export type AttendingStatus = 'active' | 'expired' | 'not_attending';

/** category id the server uses for a cancelled / undone attendance */
export const UNDONE_CATEGORY = 1;
/** category id sent on check-in */
export const CHECKED_IN_CATEGORY = 9;

export const getAttendanceRecord = (
  rowData: any,
  gatheringId: number | string | null | undefined,
  gatheringStart?: string | null,
): AttendanceRecord | null => {
  if (!rowData || !rowData.attendances) return null;
  if (gatheringId) {
    const match = rowData.attendances.find((a: any) => a && String(a.gathering_id) === String(gatheringId));
    if (match) return match;
  }
  if (gatheringStart) {
    const gStartMs = new Date(gatheringStart).getTime();
    if (!isNaN(gStartMs)) {
      return rowData.attendances.find((a: any) => {
        if (!a) return false;
        if (a.gathering_start && Math.abs(new Date(a.gathering_start).getTime() - gStartMs) < 60000) return true;
        if (a.start && Math.abs(new Date(a.start).getTime() - gStartMs) < 60000) return true;
        return false;
      }) || null;
    }
  }
  return null;
};

export const isCheckedIn = (rowData: any, gatheringId: any, gatheringStart?: string | null): boolean => {
  const record = getAttendanceRecord(rowData, gatheringId, gatheringStart) as any;
  return !!(record && record.category_id !== UNDONE_CATEGORY && record.category !== UNDONE_CATEGORY);
};

export const isCheckedOut = (rowData: any, gatheringId: any, gatheringStart?: string | null): boolean => {
  const record = getAttendanceRecord(rowData, gatheringId, gatheringStart);
  return !!(record && record.finish);
};

export const getAttendingMeetForGathering = (rowData: any, gathering: Gathering | null): AttendingMeet | null => {
  if (!rowData.attendingmeets || !rowData.attendingmeets.length) return null;
  if (!gathering || !gathering.meet_id) return rowData.attendingmeets[0];
  return rowData.attendingmeets.find((am: any) => String(am.meet_id != null ? am.meet_id : am.meet) === String(gathering.meet_id)) || null;
};

const coversStart = (am: any, start: string): boolean => {
  const gStart = new Date(start);
  const amStart = am.start ? new Date(am.start) : new Date('1970-01-01');
  const amFinish = am.finish ? new Date(am.finish) : new Date('2099-12-31');
  return gStart >= amStart && gStart <= amFinish;
};

export const getActiveAttendingMeet = (rowData: any, gathering: Gathering | null): AttendingMeet | null => {
  if (!rowData.attendingmeets || !rowData.attendingmeets.length) return null;
  if (!gathering || !gathering.start) return rowData.attendingmeets[0];
  return rowData.attendingmeets.find((am: any) => {
    const amMeetId = am.meet_id != null ? am.meet_id : am.meet;
    if (gathering.meet_id && String(amMeetId) !== String(gathering.meet_id)) return false;
    return coversStart(am, gathering.start as string);
  }) || null;
};

export const getAttendingMeetStatus = (rowData: any, gathering: Gathering | null): AttendingStatus => {
  if (!rowData || !rowData.attendingmeets || !rowData.attendingmeets.length) return 'expired';
  const am = getAttendingMeetForGathering(rowData, gathering);
  if (!am) return 'expired';
  if (!gathering || !gathering.start) return 'active';
  return coversStart(am, gathering.start) ? 'active' : 'expired';
};

/** What one attendee x gathering cell shows. */
export const cellState = (rowData: any, gathering: Gathering | null | undefined) => {
  const gatheringId = gathering && gathering.id;
  const gatheringStart = gathering && gathering.start;
  const checkedIn = isCheckedIn(rowData, gatheringId, gatheringStart);
  const checkedOut = isCheckedOut(rowData, gatheringId, gatheringStart);
  const status = getAttendingMeetStatus(rowData, gathering || null);
  return { checkedIn, checkedOut, status, notAttending: !checkedIn && status === 'not_attending' };
};

/** Who is checked in: the attending and character of the enrollment covering the gathering. */
export const attendingIdentity = (rowData: any, gathering: Gathering | null) => {
  const targetAm: any = getActiveAttendingMeet(rowData, gathering) || getAttendingMeetForGathering(rowData, gathering);
  const first: any = rowData.attendingmeets?.[0];
  return {
    targetAm,
    attendingId: targetAm
      ? (targetAm.attending_id || targetAm.attending)
      : (rowData.attending_id || (first?.attending_id || first?.attending)),
    characterId: targetAm
      ? (targetAm.character_id || targetAm.character)
      : (first?.character_id || first?.character || 1),
  };
};

export interface TogglePayloadInput {
  gathering: Gathering | null;
  record: any;
  attendingId: any;
  characterId: any;
  newCategory: number;
  encodedFile?: string | null;
  clearFile?: boolean;
  nowIso?: string;
}

/** Body of the check-in / undo check-in request. */
export const buildTogglePayload = (input: TogglePayloadInput): Record<string, any> => {
  const { gathering, record, attendingId, characterId, newCategory, encodedFile, clearFile } = input;
  const gatheringId = gathering ? gathering.id : null;
  const nowIso = input.nowIso || new Date().toISOString();
  const payload: Record<string, any> = {
    gathering: gatheringId || null,
    attending: attendingId,
    character: characterId,
    category: newCategory,
  };
  if (!gatheringId && gathering) {
    payload.meet = gathering.meet_id;
    payload.gathering_start = gathering.start;
  }
  if (encodedFile) {
    payload.encoded_file = encodedFile;
    payload.start = nowIso;
  } else if (newCategory !== UNDONE_CATEGORY && (!record || !record.start)) {
    payload.start = nowIso;
  }
  if (newCategory === UNDONE_CATEGORY) {
    payload.finish = null;
  }
  if (clearFile) {
    payload.file = null;
    payload.start = null;
    payload.finish = null;
  }
  return payload;
};

export const normalizeToggledRecord = (updated: any, newCategory: number, clearFile?: boolean) => ({
  attendance_id: updated.id,
  gathering_id: updated.gathering,
  category_id: updated.category,
  start: clearFile ? null : updated.start,
  finish: (newCategory === UNDONE_CATEGORY || clearFile) ? null : updated.finish,
  file_path: clearFile ? null : (updated.file_path || null),
  file: clearFile ? null : (updated.file_path || null),
});

/** Keeps the row's own record list in step with what the server just saved. */
export const mergeAttendanceRecord = (rowData: any, gatheringId: any, record: any): void => {
  if (!rowData.attendances) rowData.attendances = [];
  const existing = getAttendanceRecord(rowData, gatheringId);
  if (existing) {
    Object.assign(existing, record);
  } else {
    rowData.attendances.push(record);
  }
};

/**
 * After a check-in the enrollment covers that day (the server extends or creates it): mirror that on the
 * row so the other cells and the enrollment dialog agree without reloading.
 */
export const coverGatheringWithAttendingMeet = (
  rowData: any,
  gathering: Gathering | null,
  targetAm: any,
  attendingId: any,
  characterId: any,
): void => {
  if (targetAm && gathering && gathering.start) {
    const gStart = new Date(gathering.start);
    const amFinish = targetAm.finish ? new Date(targetAm.finish) : null;
    if (!amFinish || gStart > amFinish) {
      const endOfDay = new Date(gathering.start);
      endOfDay.setHours(23, 59, 59, 999);
      targetAm.finish = endOfDay.toISOString();
    }
  } else if (!targetAm && gathering) {
    const endOfDay = gathering.start ? new Date(gathering.start) : new Date();
    endOfDay.setHours(23, 59, 59, 999);
    if (!rowData.attendingmeets) rowData.attendingmeets = [];
    rowData.attendingmeets.push({
      attending_id: attendingId,
      meet_id: gathering.meet_id,
      character_id: characterId,
      start: gathering.start || new Date().toISOString(),
      finish: endOfDay.toISOString(),
    });
  }
};

export const signatureUrl = (record: any): string => {
  const filePath = record ? (record.file_path || record.file) : null;
  if (!filePath) return '';
  return (filePath.startsWith('http') || filePath.startsWith('/')) ? filePath : `/media/${filePath}`;
};

const escapeText = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Message of the "clear the signed record?" dialog (devextreme's confirm takes HTML). */
export const signatureConfirmHtml = (question: string, record: any): string => {
  const url = signatureUrl(record);
  const image = url
    ? `<br><div style="text-align: center; margin-top: 10px;"><img style="max-width: 100%; max-height: 120px; border: 1px solid #dee2e6; border-radius: 4px;" src="${escapeText(url)}" alt="Signature"></div>`
    : '';
  return `<strong>${escapeText(question)}</strong>${image}`;
};
