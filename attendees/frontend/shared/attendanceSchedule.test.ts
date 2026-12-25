import { describe, expect, it } from 'vitest';
import { NO_SCHEDULE_TEXT, describeSchedules, filterIso, setHelpText, tillAfterFrom } from './attendanceSchedule';

const meet = { meetStart: '2020-05-12T12:00:00Z', meetFinish: '2099-05-12T12:00:00Z' };
const rule = { rule: 'Weekly', start: '2020-02-09T17:15:00Z', end: '2020-02-09T20:40:00Z', location: 'Hall' };

describe('describeSchedules', () => {
  it('says so when a meet has no schedule', () => {
    expect(describeSchedules({ ...meet, rules: [] })).toEqual({ text: NO_SCHEDULE_TEXT, ruleCount: 0, lastDuration: 0 });
  });

  it('lists each rule with its place and the meet period', () => {
    const described = describeSchedules({ ...meet, rules: [rule] }, 'en-US');
    expect(described.text).toMatch(/^Weekly Sunday.* ~ Sunday.*@Hall from Tue May 12 2020 to Tue May 12 2099$/);
    expect(described.ruleCount).toBe(1);
    expect(described.lastDuration).toBe(205);
  });

  it('keeps the meet period when the only entry is not a rule', () => {
    const described = describeSchedules({ ...meet, rules: [{}] }, 'en-US');
    expect(described.text).toBe(`${NO_SCHEDULE_TEXT} from Tue May 12 2020 to Tue May 12 2099`);
    expect(described.ruleCount).toBe(0);
  });
});

describe('filter dates', () => {
  it('sends minutes only, and nothing for an empty box', () => {
    expect(filterIso(new Date('2026-12-23T06:35:47.123Z'))).toBe('2026-12-23T06:35:00.000Z');
    expect(filterIso(null)).toBeNull();
    expect(filterIso(new Date('nonsense'))).toBeNull();
  });

  it('requires till to be later than from only when both are set', () => {
    const early = new Date('2026-01-01');
    const late = new Date('2026-02-01');
    expect(tillAfterFrom(early, late)).toBe(true);
    expect(tillAfterFrom(late, early)).toBe(false);
    expect(tillAfterFrom(early, early)).toBe(false);
    expect(tillAfterFrom(null, early)).toBe(true);
    expect(tillAfterFrom(early, null)).toBe(true);
  });
});

describe('setHelpText', () => {
  it('rewrites the help text of one form item', () => {
    const form = document.createElement('div');
    form.innerHTML = '<div class="selected-meets"><div class="dx-field-item-help-text">before</div></div>';
    setHelpText(form, 'selected-meets', 'after');
    expect(form.textContent).toBe('after');
    expect(() => setHelpText(null, 'selected-meets', 'x')).not.toThrow();
  });
});
