/** Saving the main form: a multipart body plus the X- headers that ask the server for extra work. */

export interface JoinContext {
  isNew: boolean;
  /** "Add the new person to a family?" is ticked. */
  addToFamily: boolean;
  joinMeetId?: string | null;
  joinCharacter?: unknown;
  joinGathering?: string | null;
}

/** Moves the family choice from the body into headers, and adds the meet/gathering to join. */
export const completeSubmission = (
  body: FormData,
  headers: Record<string, any>,
  context: JoinContext,
): Record<string, string> => {
  if (context.isNew && context.addToFamily) {
    headers['X-Add-Folk'] = body.get('folk_id');
    headers['X-Folk-Role'] = body.get('role');
  }
  body.delete('role');
  body.delete('folk_id');
  if (context.isNew && context.joinMeetId) {
    headers['X-Join-Meet'] = context.joinMeetId;
    headers['X-Join-Character'] = context.joinCharacter;
  }
  if (context.isNew && context.joinGathering) headers['X-Join-Gathering'] = context.joinGathering;
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, String(value)]));
};

/** Where to go once saved: this page reloaded, or the new record's page instead of `.../new`. */
export const savedUrl = (href: string, savedId: string): string => {
  const url = new URL(href);
  url.searchParams.set('success', 'Saving attendee success');
  return url.href.split('/').pop()!.startsWith('new') ? url.href.replace('/new', '/' + savedId) : url.href;
};
