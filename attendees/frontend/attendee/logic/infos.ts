/** The `infos` JSON that the grids and the scheduler/emergency-contact columns write. */

type Infos = Record<string, any>;

/** The "Secret?" checkbox is a per-user flag: `show_secret[userAttendeeId] = true`. */
export const isSecretFor = (infos: Infos | undefined | null, userAttendeeId: string): boolean =>
  !!infos?.show_secret?.[userAttendeeId];

const withSecret = (showSecret: any, secret: unknown, userAttendeeId: string) => {
  const flags = (typeof showSecret === 'object' && showSecret) || {};
  if (secret) flags[userAttendeeId] = true;
  else delete flags[userAttendeeId];
  return flags;
};

/** A new row of the education / status / note grids. */
export const newPastInfos = (entered: Infos | undefined, userAttendeeId: string): Infos => {
  const infos: Infos = { show_secret: {}, comment: entered?.comment };
  if (entered?.show_secret) infos.show_secret[userAttendeeId] = true;
  return infos;
};

/**
 * An edited row of those grids: the server replaces `infos` whole, so the change (only the edited
 * keys) is folded into the old value.
 */
export const updatedPastInfos = (change: Infos, old: Infos | undefined, userAttendeeId: string): Infos => {
  const infos = old || {};
  if ('show_secret' in change) infos.show_secret = withSecret(infos.show_secret, change.show_secret, userAttendeeId);
  if ('comment' in change) infos.comment = change.comment;
  return infos;
};

/** A new row of the family / relationship grids; `typed` is what the popup's editors last reported. */
export const newFolkInfos = (
  row: { infos?: Infos },
  typed: { comment?: unknown; show_secret?: unknown },
  userAttendeeId: string,
): Infos => {
  const infos: Infos = { show_secret: {}, updating_attendees: {}, comment: typed.comment, body: null };
  if (row.infos && typed.show_secret) infos.show_secret[userAttendeeId] = true;
  return infos;
};

/** An edited row of the family / relationship grids. Mutates `change` to hold the whole `infos`. */
export const completeFolkInfos = (change: Infos, old: Infos, userAttendeeId: string): void => {
  if ('show_secret' in change) {
    change.show_secret = withSecret(old.show_secret || {}, change.show_secret, userAttendeeId);
  }
};

/**
 * The family grid's "Scheduler" and "Emergency contact" columns live on the record being edited, not
 * on the relationship: `record.infos.schedulers[otherAttendeeId]`. Applies a row's change (or, when
 * deleting the row, turns the flags off) and says whether the record has to be saved.
 */
export const applySchedulerChange = (
  record: { infos?: Infos } | null | undefined,
  attendeeId: string,
  change: Infos | undefined | null,
  deleting: boolean,
): boolean => {
  if (!change || !('schedulers' in change || 'emergency_contacts' in change)) return false;
  if (!record?.infos) return false;
  for (const [key, value] of Object.entries(change)) {
    if (key !== 'schedulers' && key !== 'emergency_contacts') continue;
    record.infos[key][attendeeId] = value;
    if (deleting && attendeeId in record.infos[key]) record.infos[key][attendeeId] = false;
  }
  return true;
};
