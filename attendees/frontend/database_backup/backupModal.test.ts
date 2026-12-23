import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindBackupModal } from './backupModal';

const byId = (id: string) => document.getElementById(id)!;
const visible = () => byId('backup-modal-overlay').style.visibility === 'visible';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <ul class="messagelist"><li>Incorrect admin password.</li></ul>
    <a href="#" id="backup-open">Download Database Backup</a>
    <div id="backup-modal-overlay" style="visibility: hidden">
      <form id="backup-form"><input id="backup-pwd-input" type="password">
        <button type="button" id="backup-cancel">Cancel</button></form>
    </div>`;
  bindBackupModal();
});
afterEach(() => vi.useRealTimers());

describe('database backup dialog', () => {
  it('opens, hides old messages and focuses the password', () => {
    byId('backup-open').click();
    expect(visible()).toBe(true);
    expect(document.querySelector<HTMLElement>('.messagelist')!.style.display).toBe('none');
    vi.advanceTimersByTime(300);
    expect(document.activeElement).toBe(byId('backup-pwd-input'));
  });

  it.each([
    ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
    ['Cancel', () => byId('backup-cancel').click()],
    ['submit', () => byId('backup-form').dispatchEvent(new Event('submit', { cancelable: true }))],
  ])('closes on %s and then forgets the password', (_name, act) => {
    byId('backup-open').click();
    (byId('backup-pwd-input') as HTMLInputElement).value = 'secret';
    act();
    expect(visible()).toBe(false);
    expect((byId('backup-pwd-input') as HTMLInputElement).value).toBe('secret');
    vi.advanceTimersByTime(200);
    expect((byId('backup-pwd-input') as HTMLInputElement).value).toBe('');
  });
});
