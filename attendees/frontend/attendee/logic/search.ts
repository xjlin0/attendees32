/** The "maybe it already exists" grid: any of the typed names or phones, or nothing to search for. */
export const duplicateFilter = (terms: Array<string | null | undefined>): string | null => {
  const given = terms.filter(Boolean);
  if (!given.length) return null;
  return JSON.stringify(given.map((term) => ['infos', 'contains', term]).flatMap((c) => [c, 'or']));
};

export const LOAD_OPTION_KEYS = [
  'skip',
  'take',
  'sort',
  'filter',
  'searchExpr',
  'searchOperation',
  'searchValue',
  'group',
];

const notEmpty = (value: unknown) => {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return value !== null && Object.keys(value as object).length > 0;
  return ![undefined, null, '', NaN].includes(value as any);
};

/** The parts of DevExtreme's load options that the lookup endpoints understand. */
export const lookupArgs = (loadOptions: Record<string, any>): Record<string, any> =>
  Object.fromEntries(
    LOAD_OPTION_KEYS.filter((key) => key in loadOptions && notEmpty(loadOptions[key])).map((key) => [
      key,
      loadOptions[key],
    ]),
  );
