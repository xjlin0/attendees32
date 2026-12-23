const day = (date: Date) => date.toLocaleDateString('sv-SE'); // yyyy-MM-dd in local time

/**
 * The "Real birthday" rule: true, or the reason. `value` is the editor's value, a `yyyy-MM-dd`
 * string for a saved date.
 */
export const birthdayProblem = (value: any, now = new Date()): string | null => {
  if (value === null) return null;
  if (value > day(now)) return "Birthday can't be future";
  if (value < day(new Date(new Date(now).setFullYear(1799)))) {
    return 'Birthday year should be 4 digit, like 1980 instead of  2 digit 80';
  }
  return null;
};

/** `2001--09-` -> `2001-09`; empty -> null. For the grids' free-text "when" date. */
export const cleanPartialDate = (value: string | null | undefined): string | null => {
  const when = value && value.trim();
  return when ? when.replace(/-+/g, '-').replace(/^-+|-+$/g, '') : null;
};

export const DIGITS_AND_DASHES = /^[0-9\-]+$/;
export const PARTIAL_DATE_MESSAGE =
  'Only digits and dashes allowed. Format: YYYY-MM-DD, enter year 1800 if year unknown';
