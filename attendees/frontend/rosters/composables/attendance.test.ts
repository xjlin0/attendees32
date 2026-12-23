import { describe, it, expect } from 'vitest';
import {
  CHECKED_IN_CATEGORY,
  UNDONE_CATEGORY,
  attendingIdentity,
  buildTogglePayload,
  cellState,
  coverGatheringWithAttendingMeet,
  mergeAttendanceRecord,
  normalizeToggledRecord,
  signatureConfirmHtml,
  signatureUrl,
} from './attendance';

const gathering = { id: 5, meet_id: 1, start: '2026-05-03T17:00:00Z' };
const enrolled = { meet_id: 1, attending_id: 77, character_id: 3, start: '2026-01-01', finish: '2027-01-01' };

describe('cellState', () => {
  it('is checked in until the record is undone, and checked out once it has a finish', () => {
    const row = { attendingmeets: [enrolled], attendances: [{ gathering_id: 5, category_id: CHECKED_IN_CATEGORY }] };
    expect(cellState(row, gathering)).toMatchObject({ checkedIn: true, checkedOut: false, status: 'active' });
    row.attendances = [{ gathering_id: 5, category_id: UNDONE_CATEGORY }];
    expect(cellState(row, gathering).checkedIn).toBe(false);
    row.attendances = [{ gathering_id: 5, category_id: CHECKED_IN_CATEGORY, finish: 'x' } as any];
    expect(cellState(row, gathering).checkedOut).toBe(true);
  });

  it('finds a record of a not yet created gathering by its start time', () => {
    const row = { attendances: [{ gathering_start: gathering.start, category_id: CHECKED_IN_CATEGORY }] };
    expect(cellState(row, { ...gathering, id: null }).checkedIn).toBe(true);
  });

  it('is expired when no enrollment covers the gathering', () => {
    const row = { attendingmeets: [{ ...enrolled, finish: '2026-02-01' }] };
    expect(cellState(row, gathering).status).toBe('expired');
  });
});

describe('buildTogglePayload', () => {
  const base = { attendingId: 77, characterId: 3, record: null, nowIso: 'NOW' };

  it('names the meet and start when the gathering does not exist yet', () => {
    expect(buildTogglePayload({ ...base, gathering: { ...gathering, id: null }, newCategory: CHECKED_IN_CATEGORY }))
      .toEqual({ gathering: null, attending: 77, character: 3, category: 9, meet: 1, gathering_start: gathering.start, start: 'NOW' });
  });

  it('keeps the recorded start, and clears finish and file on undo', () => {
    expect(buildTogglePayload({ ...base, gathering, record: { start: 'T' }, newCategory: CHECKED_IN_CATEGORY }).start)
      .toBeUndefined();
    expect(buildTogglePayload({ ...base, gathering, newCategory: UNDONE_CATEGORY, clearFile: true }))
      .toEqual({ gathering: 5, attending: 77, character: 3, category: 1, finish: null, file: null, start: null });
  });

  it('sends a signature with a start time', () => {
    const payload = buildTogglePayload({ ...base, gathering, newCategory: CHECKED_IN_CATEGORY, encodedFile: 'data:x' });
    expect(payload).toMatchObject({ encoded_file: 'data:x', start: 'NOW' });
  });
});

describe('row bookkeeping', () => {
  it('replaces the record of the same gathering', () => {
    const row: any = { attendances: [{ gathering_id: 5, category_id: 9 }] };
    mergeAttendanceRecord(row, 5, normalizeToggledRecord({ id: 2, gathering: 5, category: 1, finish: 'T' }, UNDONE_CATEGORY));
    expect(row.attendances).toHaveLength(1);
    expect(row.attendances[0]).toMatchObject({ attendance_id: 2, category_id: 1, finish: null });
  });

  it('takes the attending and character of the enrollment covering the gathering', () => {
    expect(attendingIdentity({ attendingmeets: [enrolled] }, gathering)).toMatchObject({ attendingId: 77, characterId: 3 });
    expect(attendingIdentity({ attending_id: 8, attendingmeets: [] }, gathering)).toMatchObject({ attendingId: 8, characterId: 1 });
  });

  it('adds or extends the enrollment after a check-in', () => {
    const row: any = {};
    coverGatheringWithAttendingMeet(row, gathering, null, 77, 3);
    expect(row.attendingmeets[0]).toMatchObject({ attending_id: 77, meet_id: 1, character_id: 3 });
    const ended: any = { finish: '2026-02-01T00:00:00Z' };
    coverGatheringWithAttendingMeet(row, gathering, ended, 77, 3);
    expect(new Date(ended.finish) >= new Date(gathering.start)).toBe(true);
  });
});

describe('signature', () => {
  it('resolves stored paths under /media/', () => {
    expect(signatureUrl({ file: 'a/b.jpg' })).toBe('/media/a/b.jpg');
    expect(signatureUrl({ file_path: '/x.jpg' })).toBe('/x.jpg');
    expect(signatureUrl(null)).toBe('');
  });

  it('escapes the name and path put into the confirm dialog', () => {
    const html = signatureConfirmHtml('Clear <b>?', { file: '"><script>' });
    expect(html).toContain('Clear &lt;b&gt;?');
    expect(html).not.toContain('<script>');
  });
});
