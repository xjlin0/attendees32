/** Focus the login box, name a new passkey after the device, and explain WebAuthn failures. */

export function deviceName(userAgent: string, platform = '', maxTouchPoints = 0): string {
  const ua = userAgent.toLowerCase();
  if (/iphone/.test(ua)) return 'iPhone unlock';
  if (/ipad/.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'iPad unlock';
  if (/mac os/.test(ua)) return 'Mac unlock';
  if (/android/.test(ua)) return 'Android unlock';
  if (/windows/.test(ua)) return 'Windows unlock';
  return 'device unlock';
}

/** allauth suggests names like "Master key"; a name somebody typed is left alone. */
export function isPlaceholderName(value: string): boolean {
  const current = value.toLowerCase();
  return current === '' || ['key', 'master', 'backup'].some((word) => current.includes(word));
}

export function errorMessage(exception: { name?: string; message?: string }): string {
  const message = exception.message || String(exception);
  if (exception.name === 'InvalidStateError' || message.includes('already registered') || message.includes('contains one of the credentials')) {
    return 'This security key or device is already registered to your account. You do not need to add it again. Just use the existing key.';
  }
  if (exception.name === 'NotAllowedError' || message.includes('timed out') || message.includes('cancelled') || message.includes('canceled')) {
    return 'The security key operation was cancelled, timed out, or Bluetooth was disabled. If you are using a phone to scan, please ensure Bluetooth is turned ON on both your computer and phone. On Windows, you can also check if Bluetooth Support, Device Association and Windows Biometric Service are running in services.msc.';
  }
  return message;
}

export function prepareForm() {
  document.querySelector<HTMLInputElement>('#id_login, input[name="login"]')?.focus();

  const { pathname } = window.location;
  if (!pathname.includes('webauthn/add') && !pathname.includes('mfa/add')) return;

  const nameInput = document.querySelector<HTMLInputElement>('input[name="name"]');
  if (nameInput && isPlaceholderName(nameInput.value)) {
    nameInput.value = deviceName(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  }
  const passwordless = document.querySelector<HTMLInputElement>('input[name="passwordless"]');
  if (passwordless) passwordless.checked = true;
}

function alertContainer(): HTMLElement | null {
  const existing = document.getElementById('webauthn-error-alert');
  if (existing) return existing;
  const target =
    document.querySelector('.col-md-8.offset-md-2') || document.querySelector('form') || document.querySelector('.container');
  if (!target) return null;
  const container = document.createElement('div');
  container.id = 'webauthn-error-alert';
  container.className = 'alert alert-danger alert-dismissible fade show mt-3';
  container.setAttribute('role', 'alert');
  target.insertBefore(container, target.firstChild);
  return container;
}

export function showError(event: Event) {
  const detail = (event as CustomEvent).detail;
  if (!detail?.tags?.includes('webauthn')) return;
  event.preventDefault();

  const container = alertContainer();
  if (!container) return;
  const title = document.createElement('strong');
  title.textContent = 'Notice:';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn-close';
  close.dataset.bsDismiss = 'alert';
  close.setAttribute('aria-label', 'Close');
  container.replaceChildren(title, ` ${errorMessage(detail.exception || {})} `, close);
  container.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export function install() {
  window.addEventListener('DOMContentLoaded', prepareForm);
  document.addEventListener('allauth.error', showError);
}
