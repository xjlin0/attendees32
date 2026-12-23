/** A real form in a div, so that password managers can fill the password in. */

export function bindBackupModal(root: Document = document) {
  const modal = root.getElementById('backup-modal-overlay');
  if (!modal) return;
  const password = () => root.getElementById('backup-pwd-input') as HTMLInputElement | null;

  const show = (visible: boolean) => {
    modal.style.visibility = visible ? 'visible' : 'hidden';
    modal.style.opacity = visible ? '1' : '0';
    modal.style.pointerEvents = visible ? 'auto' : 'none';
  };

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close();
  };

  const open = () => {
    const messages = root.querySelector<HTMLElement>('.messagelist');
    if (messages) messages.style.display = 'none'; // hide earlier errors, such as a wrong password
    show(true);
    setTimeout(() => password()?.focus(), 300); // give the password manager time to fill
    root.addEventListener('keydown', closeOnEscape);
  };

  const close = () => {
    show(false);
    // Cleared late, so a submit that is on its way still carries the password.
    setTimeout(() => {
      const input = password();
      if (input) input.value = '';
    }, 200);
    root.removeEventListener('keydown', closeOnEscape);
  };

  root.getElementById('backup-open')?.addEventListener('click', open);
  root.getElementById('backup-cancel')?.addEventListener('click', close);
  root.getElementById('backup-form')?.addEventListener('submit', close);
}
