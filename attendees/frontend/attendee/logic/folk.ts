/** Multipart bodies of the family / relationship grids, as `datagrid_data_familyattendees` reads them. */

const DATES = ['start', 'finish'];

export interface FolkUpload {
  /** The file chosen in the edit popup, if any. */
  file?: File | null;
  /** "delete current file" is ticked. */
  clearFile?: boolean;
}

export const folkUpdateBody = (values: Record<string, any>, { file, clearFile }: FolkUpload): FormData => {
  const body = new FormData();
  for (const [key, value] of Object.entries(values || {})) {
    if (key === 'folk') body.append('folk', value.id); // the grid edits folk.id; the API takes the folk's id
    else if (key !== 'file') body.append(key, DATES.includes(key) ? (value === null ? '' : value) : JSON.stringify(value));
  }
  if (file) body.set('file', file);
  if (clearFile) body.set('file', '');
  return body;
};

export const folkInsertBody = (values: Record<string, any>, { file, clearFile }: FolkUpload): FormData => {
  const body = new FormData();
  for (const [key, value] of Object.entries(values || {})) {
    if (key === 'infos') body.set(key, JSON.stringify(value));
    else if (key === 'folk') body.set('folk', value.id);
    else if (key === 'file') {
      if (file) body.set('file', file);
    } else body.append(key, value);
  }
  if (clearFile) body.set('file', '');
  return body;
};

/** Above this size the grid shows its "Uploading..." panel. */
export const isBigFile = (file?: File | null) => !!file && file.size > 1024 * 1024;
