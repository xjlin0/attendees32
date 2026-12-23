/**
 * What AttendeeMerge.vue asks the server and what it reads out of the answers.
 * Pages use the component, not this file.
 */
import { request } from './http';

export const MERGE_ENDPOINT = '/persons/api/datagrid_data_attendee/';
export const DIVISIONS_ENDPOINT = '/whereabouts/api/user_divisions/';

export type Side = 'primary' | 'duplicate';

export interface MergePreview {
  primary: { id: string; name: string };
  duplicate: { id: string; name: string };
  details: Record<string, { primary?: any; duplicate?: any }>;
  contacts: Record<string, { value: any; from: Side }>;
  moves: Record<string, number>;
}

/** A value as it reads on the screen. `blank` is printed greyed. */
export interface Shown {
  text: string;
  blank: boolean;
}

const LABELS: Record<string, string> = {
  first_name: 'First name',
  last_name: 'Last name',
  first_name2: 'First name 2',
  last_name2: 'Last name 2',
  gender: 'Gender',
  actual_birthday: 'Birthday',
  estimated_birthday: 'Estimated birthday',
  deathday: 'Death date',
  division: 'Division',
  photo: 'Photo',
};

export const WHO: Record<Side, string> = { primary: 'older record', duplicate: 'newer record' };

export function label(name: string): string {
  if (name.startsWith('fixed.')) {
    const key = name.slice('fixed.'.length).replace(/_/g, ' ');
    return key.charAt(0).toUpperCase() + key.slice(1);
  }
  return LABELS[name] || name;
}

const has = (value: unknown) => value !== null && value !== undefined && value !== '';

export function shown(name: string, value: any, divisions: Record<string, string>, grades: any): Shown {
  const as = (text: unknown): Shown => ({ text: String(text), blank: false });
  if (!has(value)) return { text: 'blank', blank: true };
  if (name === 'division') return as(divisions[value] || value);
  if (name === 'photo') return as('a photo');
  if (name === 'fixed.grade') return as(grades?.[value] !== undefined ? grades[value] : value);
  return as(value);
}

/** The organization's grade names, as Django's json_script printed them on the page. */
export function gradesFromPage(): any {
  const converter = document.getElementById('organization-grade-converter');
  return converter ? JSON.parse(converter.textContent || '[]') : [];
}

/** The merge screen, sorted into its sections. */
export function screenModel(preview: MergePreview, divisions: Record<string, string>, grades: any) {
  const show = (name: string, value: any) => shown(name, value, divisions, grades);
  const choose: { name: string; label: string; options: { side: Side; value: Shown }[] }[] = [];
  const one: { name: string; label: string; value: Shown; from: Side }[] = [];
  const same: { name: string; label: string; value: Shown }[] = [];
  const photos: { label: string; text: string }[] = [];

  Object.entries(preview.details).forEach(([name, values]) => {
    const row = { name, label: label(name) };
    if (has(values.primary) && has(values.duplicate) && String(values.primary) !== String(values.duplicate)) {
      if (name === 'photo') {
        photos.push({ label: row.label, text: "the older record's stays; the other can be uploaded afterwards" });
        return;
      }
      choose.push({
        ...row,
        options: (['primary', 'duplicate'] as Side[]).map((side) => ({ side, value: show(name, values[side]) })),
      });
    } else if (has(values.primary) && has(values.duplicate)) {
      same.push({ ...row, value: show(name, values.primary) });
    } else {
      const from: Side = has(values.primary) ? 'primary' : 'duplicate';
      one.push({ ...row, value: show(name, values[from]), from });
    }
  });

  // Contacts: every value from both records, in the slot it will get.
  const byKind: Record<string, { key: string; value: any; note: string }[]> = {};
  Object.entries(preview.contacts).forEach(([key, entry]) => {
    const kind = key.replace(/[0-9]+$/, '');
    const directory = key === 'phone1' || key === 'email1' ? ', in directory' : '';
    (byKind[kind] = byKind[kind] || []).push({ key, value: entry.value, note: `${key}${directory} · ${WHO[entry.from]}` });
  });
  const contacts = Object.entries(byKind).map(([kind, lines]) => ({
    label: `${kind.charAt(0).toUpperCase()}${kind.slice(1)}s`,
    lines,
  }));

  const counted = (number: number, single: string, many: string) => `${number} ${number === 1 ? single : many}`;
  const counts = preview.moves;
  const moves = [
    { label: 'Groups', text: counted(counts.enrollments, 'enrollment', 'enrollments') },
    { label: 'Attendance', text: counted(counts.attendances, 'check-in', 'check-ins') },
    { label: 'Family and relationships', text: counted(counts.memberships, 'membership', 'memberships') },
    { label: 'Addresses', text: counted(counts.addresses, 'address', 'addresses') },
    { label: 'Notes', text: counted(counts.notes, 'note', 'notes') },
    { label: 'Statuses', text: counted(counts.statuses, 'status', 'statuses') },
    { label: 'Registrations', text: counted(counts.registrations, 'registration', 'registrations') },
    ...photos,
  ];

  return { choose, contacts, one, same, moves };
}

/** The values to write after the merge: the fields where the newer record was picked. */
export function picksFrom(preview: MergePreview, picked: Record<string, Side>): Record<string, any> {
  const picks: Record<string, any> = {};
  Object.entries(picked).forEach(([name, side]) => {
    if (side === 'duplicate') picks[name] = preview.details[name].duplicate;
  });
  return picks;
}

/** One match of the picker: name, birthday, family, phone. */
export function matchLine(row: any): { name: string; details: string[]; removed: boolean } {
  const families = (row.folkattendee_set || [])
    .filter((membership: any) => membership.folk && membership.folk.category === 0)
    .map((membership: any) => membership.folk.display_name);
  const name = (row.infos.names || {}).original || `${row.first_name || ''} ${row.last_name || ''}`.trim();
  const details = [
    row.actual_birthday || '',
    families.join(', '),
    (row.infos.contacts && row.infos.contacts.phone1) || '',
  ].filter(Boolean).map(String);
  return { name, details, removed: Boolean(row.is_removed) };
}

/** The server's reason when it gave one. */
export function reason(error: any, fallback: string): string {
  const body = error?.body;
  return (body && (body.detail || body.primary)) || fallback;
}

/** The organization's live records whose names or contacts contain the words. */
export const searchRecords = (term: string) =>
  request(MERGE_ENDPOINT, { data: { searchValue: term, take: 10 } });

export const previewMerge = (oneId: string, otherId: string) =>
  request<MergePreview>(`${MERGE_ENDPOINT}merge_preview/`, { data: { a: oneId, b: otherId } });

/** {id: display_name} */
export async function fetchDivisions(): Promise<Record<string, string>> {
  const result = await request(DIVISIONS_ENDPOINT);
  const divisions: Record<string, string> = {};
  (result.data || result).forEach((division: any) => {
    divisions[division.id] = division.display_name;
  });
  return divisions;
}

/** Merges, then writes the picks on the merged record as an ordinary edit. */
export async function mergeRecords(preview: MergePreview, picks: Record<string, any>) {
  await request(`${MERGE_ENDPOINT}${preview.duplicate.id}/merge/`, {
    method: 'POST',
    json: { primary: preview.primary.id },
  });
  await applyPicks(preview.primary.id, picks);
}

async function applyPicks(primaryId: string, picks: Record<string, any>) {
  if (Object.keys(picks).length === 0) return;
  const url = `${MERGE_ENDPOINT}${primaryId}/`;
  // Built on a fresh read, since the merge just changed the record.
  const record = await request(url);
  const body: Record<string, any> = {};
  Object.entries(picks).forEach(([name, value]) => {
    if (name.startsWith('fixed.')) {
      record.infos.fixed = record.infos.fixed || {};
      record.infos.fixed[name.slice('fixed.'.length)] = value;
      body.infos = record.infos;
    } else {
      body[name] = value;
    }
  });
  await request(url, { method: 'PATCH', json: body, headers: { 'X-Target-Attendee-Id': primaryId } });
}

export const unmergeRecord = (duplicateId: string) =>
  request(`${MERGE_ENDPOINT}${duplicateId}/unmerge/`, { method: 'POST' });
