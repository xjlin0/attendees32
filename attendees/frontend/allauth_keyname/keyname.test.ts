import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceName, errorMessage, isPlaceholderName, prepareForm, showError } from './keyname';

const webauthnError = (exception: unknown, tags = ['webauthn']) =>
  new CustomEvent('allauth.error', { detail: { tags, exception }, cancelable: true });

describe('device names', () => {
  it('names the passkey after the device', () => {
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('iPhone unlock');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 5)).toBe('iPad unlock');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 0)).toBe('Mac unlock');
    expect(deviceName('Mozilla/5.0 (Linux; Android 14)')).toBe('Android unlock');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0)')).toBe('Windows unlock');
    expect(deviceName('curl')).toBe('device unlock');
  });

  it('only replaces placeholder names', () => {
    expect(isPlaceholderName('')).toBe(true);
    expect(isPlaceholderName('Master Key')).toBe(true);
    expect(isPlaceholderName('Backup')).toBe(true);
    expect(isPlaceholderName("Jack's phone")).toBe(false);
  });
});

describe('errorMessage', () => {
  it('explains the two common failures and passes others through', () => {
    expect(errorMessage({ name: 'InvalidStateError' })).toContain('already registered');
    expect(errorMessage({ message: 'The operation timed out' })).toContain('cancelled, timed out');
    expect(errorMessage({ name: 'Odd', message: 'something else' })).toBe('something else');
  });
});

describe('on the page', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    document.body.innerHTML = '<div class="container"><form><input name="login" id="id_login"></form></div>';
  });

  it('focuses the login box', () => {
    prepareForm();
    expect(document.activeElement?.id).toBe('id_login');
  });

  it('shows one dismissible notice, as text', () => {
    const first = webauthnError({ message: 'first' });
    showError(first);
    showError(webauthnError({ message: '<b>second</b>' }));
    expect(first.defaultPrevented).toBe(true);
    const alerts = document.querySelectorAll('#webauthn-error-alert');
    expect(alerts).toHaveLength(1);
    expect(document.querySelector('form')!.firstElementChild).toBe(alerts[0]);
    expect(alerts[0].textContent?.trim()).toBe('Notice: <b>second</b>');
    expect(alerts[0].querySelector('button.btn-close[data-bs-dismiss="alert"]')).not.toBeNull();
  });

  it('leaves other errors to allauth', () => {
    const event = webauthnError({}, ['other']);
    showError(event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.getElementById('webauthn-error-alert')).toBeNull();
  });
});
