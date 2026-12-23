/** Phone numbers and e-mail addresses out of an attendee's `infos.contacts`. */

const entries = (contacts: unknown, regex: RegExp): string[] =>
  contacts !== null && typeof contacts === 'object'
    ? Object.entries(contacts as Record<string, any>)
        .filter(([key, value]) => regex.test(key) && value !== null && value !== undefined && value !== '')
        .map(([, value]) => value)
    : [];

/** The raw values of the contacts whose key matches, for the spreadsheet. */
export const valuesByMatchingKeys = entries;

/** The trimmed values shown in the grid's Phone and Email columns. */
export const contactsMatching = (contacts: unknown, regex: RegExp): string[] =>
  entries(contacts, regex).map((value) => value.trim());

const format = (n: string, a: number, b: number, c: number) => `${n.slice(0, a)}(${n.slice(a, b)})${n.slice(b, c)}-${n.slice(c)}`;

/** `+15105550352` -> `+1(510)555-0352`; numbers of unknown countries are left as they are. */
export function formatPhoneNumber(n: string): string {
  if (!n) return '';
  if (n.startsWith('+1') && n.length === 12) return format(n, 2, 5, 8); // US
  if (n.startsWith('+86') && [11, 12, 13].includes(n.length)) return n.length < 13 ? format(n, 3, 5, 9) : format(n, 3, 6, 10); // China
  if (n.startsWith('+886') && [12, 13].includes(n.length)) {
    // Taiwan
    if (n.length > 12 && n[4] === '9') return format(n, 4, 7, 10);
    return n.length > 12 ? format(n, 4, 5, 9) : format(n, 4, 5, 8);
  }
  if (n.startsWith('+852') && n.length === 12) return format(n, 1, 4, 8); // HK
  if (n.startsWith('+65') && n.length === 11) return `${n.slice(0, 3)}()${n.slice(3, 7)}-${n.slice(7)}`; // Singapore has no area code
  if (n.startsWith('+60') && [11, 12, 13].includes(n.length)) {
    // Malaysia
    if (n.length > 12) return format(n, 3, 5, 9);
    if (n.length < 12) return n.startsWith('+608') ? format(n, 3, 5, 8) : format(n, 3, 4, 7);
    return n.startsWith('+601') ? format(n, 3, 5, 8) : format(n, 3, 4, 8);
  }
  return n; // UK numbers are not supported
}
