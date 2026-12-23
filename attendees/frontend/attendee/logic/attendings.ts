export interface Attending {
  attending_id?: number | string;
  attending_is_removed?: boolean;
  attending_label?: string | null;
  registrant?: any;
  registration_assembly?: string | null;
  [key: string]: any;
}

export interface AttendingButton {
  id: string;
  label: string;
  title: string;
}

/** The record's `attendingmeets`, one per attending, without the removed ones. */
export const attendingsById = (list: Attending[] = []): Record<string, Attending> =>
  list.reduce<Record<string, Attending>>(
    (all, now) => (now.attending_is_removed ? all : { ...all, [now.attending_id as string]: now }),
    {},
  );

/** The "registrant/group" buttons. `name` (the record's own name) is shown as "Self". */
export const attendingButtons = (attendings: Attending[], name: string): AttendingButton[] =>
  attendings
    .filter((attending) => attending && attending.attending_id)
    .map((attending) => {
      const inParentheses = attending.attending_label?.match(/\(([^)]+)\)/);
      let label: string;
      let title: string;
      if (inParentheses) {
        label = inParentheses[inParentheses.length - 1].replace(name, 'Self');
        title = label;
      } else if (attending.registrant) {
        const registrant = String(attending.registrant.replace(name, 'Self'));
        label = registrant + ' ' + (attending.registration_assembly || 'Generic');
        title = attending.registrant;
      } else if (attending.attending_label) {
        label = attending.attending_label.replace(/\s+/g, ' ');
        title = label;
      } else {
        label = 'Self';
        title = label;
      }
      return { id: String(attending.attending_id), label, title };
    });

/**
 * A registrant can register once per group: what the server found for the chosen pair may only be the
 * registration being edited. A record without a registration (`null`) is somebody else even when the
 * form has no registration id yet, so this compares `null` with `undefined` strictly.
 */
export const registrationIsFree = (found: Attending[], registration: { id?: unknown }): boolean =>
  found.length < 1 ||
  (found.length < 2 && (found[0].registration && found[0].registration.id) === registration.id);
