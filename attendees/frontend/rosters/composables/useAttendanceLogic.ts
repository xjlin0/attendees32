/**
 * Check-in and check-out from the rosters grid: the requests, signature and confirm dialogs, and the
 * bookkeeping that keeps the row, the header and footer counts and the column width in step. The cells
 * themselves re-render from the row, which `rowChanged` asks for.
 */
import notify from 'devextreme/ui/notify';
import { confirm } from 'devextreme/ui/dialog';
import { Endpoints, Gathering } from '../types';
import {
  formatAttendanceDisplay,
  gatheringsRegistry,
  getMeetSignatureRequiredAt,
  WARNING_NOTIFY_TIME,
} from './useLookups';
import {
  CHECKED_IN_CATEGORY,
  UNDONE_CATEGORY,
  attendingIdentity,
  buildTogglePayload,
  coverGatheringWithAttendingMeet,
  getAttendanceRecord,
  isCheckedIn,
  mergeAttendanceRecord,
  normalizeToggledRecord,
  signatureConfirmHtml,
} from './attendance';

export interface SignatureRequest {
  title?: string;
  onSign: (encodedFile: string) => Promise<void>;
}

export interface AttendanceHooks {
  /** The DataGrid instance, once mounted. */
  grid: () => any;
  /** Re-render the cells of this row. */
  rowChanged: (rowData: any) => void;
  openSignature: (request: SignatureRequest) => void;
}

const csrfToken = (): string =>
  (document.querySelector('[name=csrfmiddlewaretoken]') as HTMLInputElement | null)?.value || '';

const setEditing = (editing: boolean) => {
  if ((window as any).Attendees?.utilities) {
    (window as any).Attendees.utilities.editingEnabled = editing;
  }
};

export function useAttendanceLogic(endpoints: Endpoints, hooks: AttendanceHooks) {
  const updateGatheringCheckInCount = (gathering: Gathering | null, delta: number, colIdx?: number, colName?: string) => {
    const target = gathering || (colName && gatheringsRegistry.get(colName)) || null;
    if (!target) return;

    const newCount = Math.max(0, (target.attendances_count ?? 0) + delta);
    target.attendances_count = newCount;

    const colId = colName || (target.id ? String(target.id) : '');
    if (target.id) {
      const registered = gatheringsRegistry.get(String(target.id));
      if (registered) registered.attendances_count = newCount;
    }
    const byColumn = colId ? gatheringsRegistry.get(colId) : undefined;
    if (byColumn) byColumn.attendances_count = newCount;

    // The footer is a DevExtreme summary (no template); its text is updated in place, the header
    // re-renders from the registry.
    const grid = hooks.grid();
    if (grid && colIdx !== undefined && colIdx !== null) {
      const enrolled = target.enrolled_count ?? (target.id ? gatheringsRegistry.get(String(target.id))?.enrolled_count : undefined);
      const display = formatAttendanceDisplay(newCount, enrolled);
      grid.element().querySelectorAll(`.dx-datagrid-total-footer .roster-col-idx-${colIdx}`).forEach((cell: Element) => {
        (cell.querySelector('.dx-datagrid-summary-item') || cell).textContent = display;
      });
    }
  };

  const changeTotalAttendances = (rowData: any, delta: number) => {
    rowData.total_attendances = Math.max(0, (rowData.total_attendances || 0) + delta);
    hooks.rowChanged(rowData);
  };

  /** A column is 150px wide while somebody is checked in (room for "Checked Out"), else 100px. */
  const adjustColumnWidth = (colName: string, rowData: any, gatheringId: any, checkedIn: boolean) => {
    const grid = hooks.grid();
    if (!grid || !colName) return;
    if (checkedIn) {
      if (grid.columnOption(colName, 'width') !== 150) {
        grid.columnOption(colName, 'width', 150);
        grid.columnOption(colName, 'minWidth', 150);
      }
      return;
    }
    const anyOtherCheckedIn = !!gatheringId && grid.getVisibleRows().some((row: any) =>
      row.data && row.data !== rowData && isCheckedIn(row.data, gatheringId));
    if (!anyOtherCheckedIn) {
      grid.columnOption(colName, 'width', 100);
      grid.columnOption(colName, 'minWidth', 100);
    }
  };

  const executeAttendanceToggle = async (
    rowData: any,
    gathering: Gathering,
    colName: string,
    colIdx: number,
    newCategory: number,
    encodedFile?: string | null,
    clearFile?: boolean,
  ) => {
    const gatheringId = gathering ? gathering.id : null;
    const record: any = getAttendanceRecord(rowData, gatheringId);
    const wasCheckedIn = isCheckedIn(rowData, gatheringId);
    const { targetAm, attendingId, characterId } = attendingIdentity(rowData, gathering);

    setEditing(true);
    try {
      const recordId = record ? (record.attendance_id || record.id) : '';
      const payload = buildTogglePayload({ gathering, record, attendingId, characterId, newCategory, encodedFile, clearFile });
      const response = await fetch(`${endpoints.attendances}${recordId ? recordId + '/' : ''}`, {
        method: record ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken(),
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.detail || errData.error || 'Failed to update attendance');
      }
      const updated = await response.json();
      const normalized = normalizeToggledRecord(updated, newCategory, clearFile);

      if (gathering && updated.gathering) {
        gathering.id = updated.gathering;
        gatheringsRegistry.set(String(updated.gathering), gathering);
        if (gathering.meet_id && gathering.start) {
          gatheringsRegistry.set(`${gathering.meet_id}_${gathering.start}`, gathering);
        }
      }

      mergeAttendanceRecord(rowData, updated.gathering, normalized);
      if (newCategory !== UNDONE_CATEGORY) {
        coverGatheringWithAttendingMeet(rowData, gathering, targetAm, attendingId, characterId);
      }
      hooks.rowChanged(rowData);

      if (!wasCheckedIn && newCategory !== UNDONE_CATEGORY) {
        updateGatheringCheckInCount(gathering, 1, colIdx, colName);
        changeTotalAttendances(rowData, 1);
      } else if (wasCheckedIn && newCategory === UNDONE_CATEGORY) {
        updateGatheringCheckInCount(gathering, -1, colIdx, colName);
        changeTotalAttendances(rowData, -1);
      }
      adjustColumnWidth(colName, rowData, gathering?.id || gatheringId, newCategory !== UNDONE_CATEGORY);

      const attendeeName = rowData?.attendee_name || rowData?.name || '';
      const action = newCategory === UNDONE_CATEGORY ? 'Check-in cleared' : 'Checked in successfully';
      notify(attendeeName ? `${attendeeName}: ${action}` : action, newCategory === UNDONE_CATEGORY ? 'info' : 'success', 2000);
    } catch (err: any) {
      notify(err.message, 'error', WARNING_NOTIFY_TIME);
    } finally {
      setEditing(false);
    }
  };

  const toggleAttendance = async (rowData: any, gathering: Gathering, colName: string, colIdx: number) => {
    const gatheringId = gathering ? gathering.id : null;
    const record: any = getAttendanceRecord(rowData, gatheringId);
    const signatureRequiredAt = getMeetSignatureRequiredAt(gathering?.meet_id || null);
    const attendeeName = rowData.attendee_name || 'Attendee';

    if (!isCheckedIn(rowData, gatheringId)) {
      if (signatureRequiredAt === 'check_in') {
        hooks.openSignature({
          title: `Checking in ${attendeeName}`,
          onSign: (encodedFile) =>
            executeAttendanceToggle(rowData, gathering, colName, colIdx, CHECKED_IN_CATEGORY, encodedFile, false),
        });
      } else {
        await executeAttendanceToggle(rowData, gathering, colName, colIdx, CHECKED_IN_CATEGORY, null, false);
      }
      return;
    }

    const hasSignature = !!(record && (record.file_path || record.file));
    if (signatureRequiredAt === 'check_in' || hasSignature) {
      const confirmed = await confirm(
        signatureConfirmHtml(`Clear check-in record of ${attendeeName} and REMOVE signature?`, record),
        'UNDO check-in record?',
      );
      if (confirmed) {
        await executeAttendanceToggle(rowData, gathering, colName, colIdx, UNDONE_CATEGORY, null, true);
      }
    } else {
      await executeAttendanceToggle(rowData, gathering, colName, colIdx, UNDONE_CATEGORY, null, false);
    }
  };

  const executeCheckOut = async (
    rowData: any,
    record: any,
    newFinish: string | null,
    encodedFile?: string | null,
    clearFile?: boolean,
  ) => {
    try {
      const recordId = record.attendance_id || record.id;
      const payload: Record<string, any> = { finish: newFinish };
      if (encodedFile !== undefined && encodedFile !== null) payload.encoded_file = encodedFile;
      if (clearFile) payload.file = null;

      const response = await fetch(`${endpoints.attendances}${recordId}/`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrfToken(),
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.detail || errData.error || (newFinish ? 'Failed to check out' : 'Failed to undo check out'));
      }
      const updated = await response.json();

      const normalized = {
        attendance_id: updated.id,
        gathering_id: updated.gathering,
        category_id: updated.category,
        start: updated.start,
        finish: updated.finish,
        file_path: clearFile ? null : (updated.file_path || record.file_path || null),
        file: clearFile ? null : (updated.file_path || record.file || null),
      };
      Object.assign(record, normalized);
      mergeAttendanceRecord(rowData, updated.gathering, normalized);
      hooks.rowChanged(rowData);

      const attendeeName = rowData?.attendee_name || rowData?.name || '';
      const action = newFinish ? 'Checked out successfully' : 'Check-out undone';
      notify(attendeeName ? `${attendeeName}: ${action}` : action, newFinish ? 'success' : 'info', 2000);
    } catch (err: any) {
      notify(err.message, 'error', WARNING_NOTIFY_TIME);
    }
  };

  const markOut = async (rowData: any, gathering: Gathering) => {
    const gatheringId = gathering ? gathering.id : null;
    const record: any = getAttendanceRecord(rowData, gatheringId, gathering?.start);
    if (!record) return;

    if (!gatheringId && record.gathering_id && gathering) {
      gathering.id = record.gathering_id;
      gatheringsRegistry.set(String(record.gathering_id), gathering);
      if (gathering.meet_id && gathering.start) {
        gatheringsRegistry.set(`${gathering.meet_id}_${gathering.start}`, gathering);
      }
    }

    const signatureRequiredAt = getMeetSignatureRequiredAt(gathering?.meet_id || null);
    const attendeeName = rowData.attendee_name || 'Attendee';

    if (!record.finish) {
      if (signatureRequiredAt === 'check_out') {
        hooks.openSignature({
          title: `Checking out ${attendeeName}`,
          onSign: (encodedFile) => executeCheckOut(rowData, record, new Date().toISOString(), encodedFile, false),
        });
      } else {
        await executeCheckOut(rowData, record, new Date().toISOString(), null, false);
      }
      return;
    }

    const hasSignature = !!(record.file_path || record.file);
    if (signatureRequiredAt === 'check_out' || (hasSignature && signatureRequiredAt !== 'check_in')) {
      const confirmed = await confirm(
        signatureConfirmHtml(`Clear the time-out record of ${attendeeName} and REMOVE signature?`, record),
        'UNDO check-out record?',
      );
      if (confirmed) {
        await executeCheckOut(rowData, record, null, null, true);
      }
    } else {
      await executeCheckOut(rowData, record, null, null, false);
    }
  };

  return { toggleAttendance, markOut };
}
