import { beforeEach, describe, expect, it } from 'vitest';
import { defaultValues, keepValues, keptValues } from './directoryForm';

const divisions = [
  { id: 0, display_name: 'unspecified' },
  { id: 3, display_name: 'The Crossing' },
];

describe('directory print form', () => {
  beforeEach(() => window.history.replaceState(null, ''));

  it('starts with this month and every division chosen', () => {
    expect(defaultValues('2026 December', divisions)).toEqual({
      directoryHeader: '2026 December Directory',
      pageBreaksBeforeIndex: '0',
      indexHeader: '2026 December Area Directory',
      indexRowPerPage: '26',
      divisionSelector: ['0', '3'],
    });
  });

  it('keeps the answers with the history entry without losing other state', () => {
    window.history.replaceState({ other: 1 }, '');
    const values = { ...defaultValues('2026 December', divisions), directoryHeader: 'CFCCH' };
    keepValues(values);
    expect(keptValues()).toEqual(values);
    expect(window.history.state.other).toBe(1);
  });

  it('has nothing to restore on a fresh visit', () => {
    expect(keptValues()).toEqual({});
  });
});
