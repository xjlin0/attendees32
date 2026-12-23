/** Turns an attendee's (or parent's) contacts into the links of the enrollment dialog header. */
export interface ContactLink {
  kind: 'email' | 'phone' | 'text';
  value: string;
  /** digits (and +) only, for tel: and sms: links */
  phone?: string;
}

const PHONE_KEYS = ['phone', 'tel', 'mobile', 'cell'];

const phoneLink = (value: string): ContactLink => ({ kind: 'phone', value, phone: value.replace(/[^0-9+]/g, '') });

/**
 * @param dict `infos.contacts`, key -> value
 * @param fallback comma separated string used when the dictionary gives nothing
 */
export const contactLinks = (dict: Record<string, unknown> | null | undefined, fallback?: string | null): ContactLink[] => {
  const links: ContactLink[] = [];
  if (dict && typeof dict === 'object') {
    Object.entries(dict).forEach(([key, raw]) => {
      if (!raw) return;
      const value = String(raw).trim();
      if (!value) return;
      const name = key.toLowerCase();
      if (name.includes('email') || value.includes('@')) links.push({ kind: 'email', value });
      else if (PHONE_KEYS.some((k) => name.includes(k))) links.push(phoneLink(value));
      else links.push({ kind: 'text', value });
    });
  }

  if (links.length === 0 && fallback) {
    String(fallback).split(',').map((s) => s.trim()).filter(Boolean).forEach((part) => {
      if (part.includes('@')) links.push({ kind: 'email', value: part });
      else if (/[0-9]{7,}/.test(part.replace(/[^0-9]/g, ''))) links.push(phoneLink(part));
      else links.push({ kind: 'text', value: part });
    });
  }
  return links;
};
