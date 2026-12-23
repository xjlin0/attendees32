/**
 * Requests behind the enrollment dialog: its lookups, the attendee's enrollments, saving and ending.
 */
import { Endpoints } from '../types';
import { charactersMap, meetsInfoMap, meetsMap } from './useLookups';
import { Lookups, emptyLookups } from './attendingMeets';

const csrfToken = (): string =>
  (document.querySelector('[name=csrfmiddlewaretoken]') as HTMLInputElement | null)?.value || '';

const listOf = (response: any): any[] => {
  const list = response.data || response.results || (Array.isArray(response) ? response : []);
  return Array.isArray(list) ? list : [];
};

export function useAttendingMeets(endpoints: Endpoints) {
  const lookups: Lookups = emptyLookups();
  const meetNames: Record<string | number, string> = {};
  let loaded = false;
  let loading: Promise<void> | null = null;

  const preloadLookups = (): Promise<void> => {
    if (loaded) return Promise.resolve();
    if (loading) return loading;

    const get = (url: string) => fetch(url).then((r) => r.json()).catch(() => ({}));
    loading = (async () => {
      try {
        const [meets, characters, categories, teams] = await Promise.all([
          get(`${endpoints.meets}?take=9999&model=attendingmeet`),
          get(`${endpoints.characters}?take=9999`),
          get(`${endpoints.categories}?type=attendance&take=9999`),
          get(`${endpoints.teams}?take=9999`),
        ]);
        lookups.meets = listOf(meets);
        lookups.characters = listOf(characters);
        lookups.categories = listOf(categories);
        lookups.teams = listOf(teams);

        lookups.characters.forEach((c: any) => {
          if (c.id !== undefined && c.id !== null) {
            charactersMap.set(c.id, c);
            charactersMap.set(String(c.id), c);
          }
        });
        lookups.meets.forEach((m: any) => {
          if (m.id === undefined || m.id === null) return;
          if (m.display_name) {
            meetNames[m.id] = m.display_name;
            meetsInfoMap.set(m.id, m.display_name);
            meetsInfoMap.set(String(m.id), m.display_name);
          }
          meetsMap.set(m.id, m);
          meetsMap.set(String(m.id), m);
          if (m.slug) {
            if (m.display_name) meetsInfoMap.set(m.slug, m.display_name);
            meetsMap.set(m.slug, m);
          }
        });
        loaded = true;
      } catch (e) {
        console.error('Error preloading lookups:', e);
      } finally {
        loading = null;
      }
    })();
    return loading;
  };

  const loadEnrollments = async (attendeeId: number | string): Promise<any[]> => {
    const res = await fetch(endpoints.attendingmeets, {
      headers: { 'X-Target-Attendee-Id': String(attendeeId), 'X-CSRFToken': csrfToken() },
    });
    if (!res.ok) throw new Error('Failed to load attendee enrollments');
    return (await res.json()).data || [];
  };

  /** The attendee's attending id, looking it up or creating the attending if the row has none. */
  const ensureAttendingId = async (row: any, enrollments: any[]): Promise<any> => {
    const known = (row && (row.attending_id || row.attending)) || (enrollments[0] && enrollments[0].attending);
    if (known) {
      if (row) row.attending_id = known;
      return known;
    }
    if (!row || !row.attendee_id || !endpoints.attendings) return null;

    const target = String(row.attendee_id);
    try {
      const res = await fetch(`${endpoints.attendings}?take=1`, { headers: { 'X-Target-Attendee-Id': target } });
      if (res.ok) {
        const items = listOf(await res.json());
        if (items.length > 0 && items[0].id) {
          row.attending_id = items[0].id;
          return items[0].id;
        }
      }
    } catch (e) {
      console.warn('Could not fetch attending:', e);
    }

    try {
      const res = await fetch(endpoints.attendings, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Target-Attendee-Id': target, 'X-CSRFToken': csrfToken() },
        body: JSON.stringify({ attendee: row.attendee_id, registration: null }),
      });
      if (res.ok) {
        const created = await res.json();
        row.attending_id = created.id;
        return created.id;
      }
    } catch (e) {
      console.warn('Could not initialize attending:', e);
    }
    return null;
  };

  const send = async (url: string, method: string, attendeeId: any, body: unknown, failure: string) => {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': csrfToken(),
        'X-Target-Attendee-Id': String(attendeeId),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || failure);
    }
    return res.json().catch(() => ({}));
  };

  /** POSTs a new enrollment or PATCHes an existing one; resolves to what the server saved. */
  const saveEnrollment = async (am: any, attendeeId: any, payload: unknown) => {
    const isNew = !am.id || am.isNew;
    const url = isNew ? endpoints.attendingmeets : `${endpoints.attendingmeets}${am.id}/`;
    const saved = await send(url, isNew ? 'POST' : 'PATCH', attendeeId, payload, `Failed to ${isNew ? 'create' : 'update'} attendingmeet`);
    return saved.data || saved;
  };

  const finishEnrollment = (am: any, attendeeId: any, finish: string) =>
    send(`${endpoints.attendingmeets}${am.id}/`, 'PATCH', attendeeId, { finish }, 'Failed to end attendingmeet');

  return {
    lookups,
    meetNames,
    preloadLookups,
    loadEnrollments,
    ensureAttendingId,
    saveEnrollment,
    finishEnrollment,
  };
}
