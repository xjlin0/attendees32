import { describe, it, expect } from 'vitest';
import { contactLinks } from './contacts';

describe('contactLinks', () => {
  it('sorts the contacts into email, phone and text', () => {
    expect(contactLinks({ email1: 'a@b.org', phone1: '+1 (510) 555-0046', wechat: 'id', fax: '' })).toEqual([
      { kind: 'email', value: 'a@b.org' },
      { kind: 'phone', value: '+1 (510) 555-0046', phone: '+15105550046' },
      { kind: 'text', value: 'id' },
    ]);
  });

  it('falls back to the comma separated string', () => {
    expect(contactLinks({}, 'a@b.org, 5105550046, wechat').map((l) => l.kind)).toEqual(['email', 'phone', 'text']);
    expect(contactLinks(null, null)).toEqual([]);
  });
});
