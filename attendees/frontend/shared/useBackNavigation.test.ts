import { afterEach, describe, expect, it, vi } from 'vitest';
import { isBackNavigation } from './useBackNavigation';

const navigationType = (type: string) =>
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry]);

afterEach(() => vi.restoreAllMocks());

describe('isBackNavigation', () => {
  it('is true for a page restored from the back/forward cache', () => {
    navigationType('navigate');
    expect(isBackNavigation({ persisted: true })).toBe(true);
  });

  it('is true for a reloaded history entry', () => {
    navigationType('back_forward');
    expect(isBackNavigation({ persisted: false })).toBe(true);
  });

  it('is false for an ordinary visit', () => {
    navigationType('navigate');
    expect(isBackNavigation({ persisted: false })).toBe(false);
  });
});
