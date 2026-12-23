import { describe, expect, it } from 'vitest';
import { toParams } from './http';

describe('toParams with a key already ending in []', () => {
  it('does not add a second pair of brackets, like jQuery.param', () => {
    // the team lookup of an activity asks for the teams of its meet this way
    expect(decodeURIComponent(toParams({ 'meets[]': [9, undefined] }).toString())).toBe('meets[]=9&meets[]=');
  });
});
