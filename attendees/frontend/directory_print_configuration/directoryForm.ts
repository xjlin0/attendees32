export interface Division {
  id: number;
  display_name: string;
}

export interface DirectoryValues {
  directoryHeader: string;
  pageBreaksBeforeIndex: string | number;
  indexHeader: string;
  indexRowPerPage: string | number;
  divisionSelector: string[];
}

const HISTORY_KEY = 'directoryPrintConfiguration';

/** `month` is the server's "2026 December", in the reader's time zone. */
export const defaultValues = (month: string, divisions: Division[]): DirectoryValues => ({
  directoryHeader: `${month} Directory`,
  pageBreaksBeforeIndex: '0',
  indexHeader: `${month} Area Directory`,
  indexRowPerPage: '26',
  divisionSelector: divisions.map((division) => String(division.id)),
});

/** Remember the answers with this history entry, for coming back to it. */
export function keepValues(values: DirectoryValues) {
  window.history.replaceState(
    { ...window.history.state, [HISTORY_KEY]: JSON.parse(JSON.stringify(values)) },
    '',
  );
}

export const keptValues = (): Partial<DirectoryValues> => window.history.state?.[HISTORY_KEY] ?? {};
