/** How a stored number (`+15101234567`) is shown in the form (`+1(510)123-4567`). */
export const formatPhone = (raw?: string | null): string => {
  if (!raw) return '';
  const cut = (...ends: number[]) =>
    `${raw.slice(0, ends[0])}(${raw.slice(ends[0], ends[1])})${raw.slice(ends[1], ends[2])}-${raw.slice(ends[2])}`;
  const has = (prefix: string, ...lengths: number[]) => raw.startsWith(prefix) && lengths.includes(raw.length);

  if (has('+1', 12)) return cut(2, 5, 8); // US
  if (has('+86', 11, 12, 13)) return raw.length < 13 ? cut(3, 5, 9) : cut(3, 6, 10); // China
  if (has('+886', 12, 13)) {
    // Taiwan
    if (raw.length > 12) return raw[4] === '9' ? cut(4, 7, 10) : cut(4, 5, 9);
    return cut(4, 5, 8);
  }
  if (has('+852', 12)) return cut(1, 4, 8); // Hong Kong
  if (has('+65', 11)) return `${raw.slice(0, 3)}()${raw.slice(3, 7)}-${raw.slice(7)}`; // Singapore skips area code
  if (has('+60', 11, 12, 13)) {
    // Malaysia
    if (raw.length > 12) return cut(3, 5, 9);
    if (raw.length < 12) return raw.startsWith('+608') ? cut(3, 5, 8) : cut(3, 4, 7);
    return raw.startsWith('+601') ? cut(3, 5, 8) : cut(3, 4, 8);
  }
  return raw; // UK numbers and others are shown as stored
};

/** What the form stores for what was typed: the grouping characters are dropped. */
export const unformatPhone = (typed: string): string => typed.replace(/[-()]/g, '');

export const PHONE_PATTERN = /^(\+\d{1,3})(\(\d{0,3}\))([0-9a-zA-Z]{2,6})-([,0-9a-zA-Z]{3,10})$/;
export const PHONE_MESSAGE =
  "Must be '+' national&area code like +1(510)123-4567,890 Comma for extension, for Singapore enter +65()1234-5678, for HK enter +852()1234-5678";
