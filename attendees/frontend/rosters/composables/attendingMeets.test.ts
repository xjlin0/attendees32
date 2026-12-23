import { describe, it, expect } from 'vitest';
import {
  applySavedEnrollment,
  defaultEnrollment,
  emptyLookups,
  enrollmentChoices,
  enrollmentFormData,
  enrollmentPayload,
  enrollmentTabTitle,
  enrollmentsOfMeet,
  pageMeets,
} from './attendingMeets';

const lookups = {
  ...emptyLookups(),
  meets: [
    { id: 1, slug: 'rock', assembly: 8, display_name: 'The Rock', infos: { default_attendingmeet_in_weeks: 2, active_category: 4 } },
    { id: 2, slug: 'choir', assembly: 9, display_name: 'Choir' },
  ],
  characters: [{ id: 10, assembly: 8, slug: 'attendee' }, { id: 20, assembly: 9 }],
  teams: [{ id: 100, meet: 1 }, { id: 200, meet: 2 }],
};

describe('choices', () => {
  it('offers meets and characters of the same assembly and teams of the meets, plus the current choice', () => {
    const choices = enrollmentChoices(['rock'], lookups, { meet: 1, character: 20, team: null });
    expect(choices.meets.map((m) => m.id)).toEqual([1]);
    expect(choices.characters.map((c) => c.id)).toEqual([20, 10]);
    expect(choices.teams.map((t) => t.id)).toEqual([100]);
  });

  it('lists the page meets once, in filter order', () => {
    expect(pageMeets(['choir', 'rock', 2], lookups.meets, new Map(), new Map()).map((m) => m.display_name))
      .toEqual(['Choir', 'The Rock']);
  });

  it('puts ongoing enrollments first, then the latest finished', () => {
    const raw = [{ id: 1, meet: 1, finish: '2020-01-01' }, { id: 2, meet: 1 }, { id: 3, meet: 1, finish: '2025-01-01' }];
    expect(enrollmentsOfMeet(raw, '1').map((a) => a.id)).toEqual([2, 3, 1]);
    expect(enrollmentTabTitle(raw[0], { 1: 'The Rock' })).toBe('The Rock (2020-01-01)');
    expect(enrollmentTabTitle(raw[1], {})).toBe('Meet #1 (Ongoing)');
  });
});

describe('default enrollment and payload', () => {
  const am = defaultEnrollment({
    meetId: 1,
    lookups,
    meetsById: new Map(),
    filterData: { meets: ['rock'], startDate: new Date('2026-01-01'), endDate: new Date('2026-02-01') } as any,
    scheduledCategory: '6',
    attendingId: 77,
    now: new Date('2026-06-01').getTime(),
  });

  it('starts at the filter start when today is outside it and lasts the weeks of the meet', () => {
    expect(am).toMatchObject({ meet: 1, attending: 77, character: 10, category: 4 });
    expect(am.start).toBe('2026-01-01T00:00:00.000Z');
    expect(am.finish).toBe('2026-01-15T00:00:00.000Z');
  });

  it('keeps the other infos and sends ISO dates', () => {
    const data = enrollmentFormData({ ...am, infos: { kid_points: 20 } });
    const payload = enrollmentPayload({ ...data, note: 'hi' }, { infos: { kid_points: 20 } }, 77);
    expect(payload).toMatchObject({ start: am.start, team: null, infos: { kid_points: 20, note: 'hi' } });
  });

  it('puts the saved enrollment into the row', () => {
    const row: any = {};
    applySavedEnrollment(row, { id: 5 }, am, enrollmentFormData(am), enrollmentPayload(enrollmentFormData(am), am, 77));
    expect(row.attendingmeets).toEqual([expect.objectContaining({ attendingmeet_id: 5, meet_id: 1, character_id: 10 })]);
  });
});
