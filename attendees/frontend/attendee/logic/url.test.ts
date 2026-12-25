import { describe, expect, it } from 'vitest';
import { withoutParam } from './url';

describe('withoutParam', () => {
  it('takes one parameter out and keeps the others', () => {
    expect(withoutParam('?success=Merge+undone&x=1', 'success')).toEqual({ value: 'Merge undone', search: '?x=1' });
    expect(withoutParam('?success=', 'success')).toEqual({ value: '', search: '' });
  });

  it('leaves the address alone without it', () => {
    expect(withoutParam('?x=1', 'success')).toBeNull();
  });
});
