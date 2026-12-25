/** The contact kinds the form always shows; any other key in `infos.contacts` gets a field of its own. */
export const BASIC_CONTACTS: Record<string, null> = { phone1: null, phone2: null, email1: null, email2: null };

export const customContactKeys = (contacts: Record<string, unknown> = {}): string[] =>
  Object.keys(contacts).filter((key) => !(key in BASIC_CONTACTS));

/** Trims keys and values and drops emptied contacts. */
export const trimContacts = (contacts: Record<string, any> = {}): Record<string, any> =>
  Object.entries(contacts).reduce<Record<string, any>>((kept, [key, value]) => {
    const trimmed = value ? value.trim() : null;
    // `null in BASIC_CONTACTS` is false, so an emptied contact goes away; a value that happens to
    // be the name of a basic contact is kept as it is.
    if (trimmed || (trimmed as any) in BASIC_CONTACTS) kept[key.trim()] = trimmed;
    return kept;
  }, {});

/** Two-level merge of `old` into `next`, the new values winning. Mutates `next`. */
export const merge2d = (next: any, old: any): void => {
  if (!next || typeof next !== 'object' || !old || typeof old !== 'object') return;
  for (const [key, value] of Object.entries<any>(old)) {
    if (value && typeof value === 'object') {
      next[key] = { ...value, ...(next[key] || {}) };
    } else if (!(key in next)) {
      next[key] = value;
    }
  }
};
