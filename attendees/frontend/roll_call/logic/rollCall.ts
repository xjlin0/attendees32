/** What a press on "Check in" or "Check out" does, decided apart from the grid that stores it. */

export type RollCallButton = 'checkIn' | 'checkOut';

export const SCHEDULED_CATEGORY = 1;
export const CHECK_IN_CATEGORY = 9;

export interface RollCallPress {
  button: RollCallButton;
  /** The state of the box after the press. */
  checked: boolean;
  /** `meet.infos.signature_required_at`: 'check_in', 'check_out' or unset. */
  signatureRequiredAt: string | null | undefined;
  hasSignature: boolean;
  attendeeName: string;
}

/** Cell values to save, in order. `file` is not a column of the grid, so it is never cleared: it is kept for audit. */
export type Changes = Array<[field: string, value: unknown]>;

export type RollCallPlan =
  | { step: 'sign'; title: string; changes: (encodedFile: string) => Changes }
  | { step: 'save'; changes: () => Changes }
  | { step: 'confirm'; title: string; message: string; changes: () => Changes };

export function planRollCall(press: RollCallPress): RollCallPlan {
  const { button, checked, signatureRequiredAt, hasSignature, attendeeName } = press;
  const now = () => new Date().toISOString();

  if (button === 'checkIn') {
    if (checked) {
      const arrived = (): Changes => [['category', CHECK_IN_CATEGORY], ['start', now()]];
      return signatureRequiredAt === 'check_in'
        ? { step: 'sign', title: `Checking in ${attendeeName}`, changes: (file) => [...arrived(), ['encoded_file', file]] }
        : { step: 'save', changes: arrived };
    }
    const cleared = (): Changes => [['category', SCHEDULED_CATEGORY], ['start', null], ['finish', null]];
    return signatureRequiredAt === 'check_in' || hasSignature
      ? {
          step: 'confirm',
          title: 'UNDO check-in record?',
          message: `Clear check-in record of ${attendeeName} and REMOVE signature?`,
          changes: cleared,
        }
      : { step: 'save', changes: cleared };
  }

  if (checked) {
    const left = (): Changes => [['finish', now()]];
    return signatureRequiredAt === 'check_out'
      ? { step: 'sign', title: `Checking out ${attendeeName}`, changes: (file) => [...left(), ['encoded_file', file]] }
      : { step: 'save', changes: left };
  }
  const stillHere = (): Changes => [['finish', null]];
  return signatureRequiredAt === 'check_out' || (hasSignature && signatureRequiredAt !== 'check_in')
    ? {
        step: 'confirm',
        title: 'UNDO check-out record?',
        message: `Clear the time-out record of ${attendeeName} and REMOVE signature?`,
        changes: stillHere,
      }
    : { step: 'save', changes: stillHere };
}

export const signatureUrl = (path: string): string =>
  path.startsWith('http') || path.startsWith('/') ? path : `/media/${path}`;

/** The confirm dialog takes HTML. Built as elements and serialised, so names and paths are escaped. */
export function confirmMessageHtml(message: string, filePath: string | null | undefined): string {
  const box = document.createElement('div');
  box.appendChild(document.createElement('strong')).textContent = message;
  if (filePath) {
    box.appendChild(document.createElement('br'));
    const frame = box.appendChild(document.createElement('div'));
    frame.setAttribute('style', 'text-align: center; margin-top: 10px;');
    const image = frame.appendChild(document.createElement('img'));
    image.setAttribute('style', 'max-width: 100%; max-height: 120px; border: 1px solid #dee2e6; border-radius: 4px;');
    image.setAttribute('src', signatureUrl(filePath));
    image.setAttribute('alt', 'Signature');
  }
  return box.innerHTML;
}
