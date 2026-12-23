import { describe, it, expect } from 'vitest';
import { allAttendingsColumns, birthday, dataAttendingsColumns } from './columns';

const MEETS = [{ slug: 'm1', display_name: 'Meet one' }];
const names = (columns: any[]) => columns.map((c) => c.caption || c.dataField);
const ROW = {
  meets_info: { m1: 'Leader' },
  attendee: { actual_birthday: null, estimated_birthday: '2000-06-15T12:00:00', infos: { fixed: { grade: 3 } } },
};

describe('attendings columns', () => {
  it('keeps the two pages’ columns, with the hidden meet columns in the middle', () => {
    expect(names(allAttendingsColumns(MEETS))).toEqual([
      'id', 'attendee', 'Meet one', 'division', 'grade', 'Birthday', 'Age', 'Families/Caregivers', 'Self emails',
      'Families emails', 'Self phones', 'Families phones', 'Food pref',
    ]);
    expect(names(dataAttendingsColumns(MEETS, '/d/'))).toEqual([
      'id', 'attendee', 'attendee.division', 'Meet one', 'Birthday', 'Self emails', 'Self phones',
    ]);
  });

  it('reads the meet, the grade and either birthday', () => {
    const [meet] = allAttendingsColumns(MEETS).filter((c: any) => c.dataField === 'm1') as any[];
    expect(meet.visible).toBe(false);
    expect(meet.calculateCellValue(ROW)).toBe('Leader');
    const grade = allAttendingsColumns(MEETS).find((c: any) => c.caption === 'grade') as any;
    expect(grade.calculateCellValue(ROW)).toBe(3);
    expect(birthday(ROW)).toBe(new Date('2000-06-15T12:00:00').toLocaleDateString());
    expect(birthday({ attendee: {} })).toBeNull();
  });
});
