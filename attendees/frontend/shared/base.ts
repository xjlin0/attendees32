/**
 * Shared base module for Attendees frontend applications.
 * Sets client timezone cookie for backend detection and highlights active navbar navigation link.
 */

export const initBase = (): void => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  // Detect and set client timezone cookie for Django backend
  try {
    const timeZoneName = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZoneName) {
      document.cookie = 'timezone=' + encodeURIComponent(timeZoneName) + ';SameSite=Lax; path=/';
    }
  } catch (e) {
    console.warn('Failed to detect client timezone:', e);
  }

  // Highlight active navbar menu item based on current URL
  const highlightActiveNavbar = () => {
    try {
      const currentPath = location.pathname + location.search;
      const currentMenuItem = document.querySelector(`a[href="${currentPath}"]`);
      if (currentMenuItem) {
        currentMenuItem.classList.add('active');
        const navItem = currentMenuItem.closest('li.nav-item');
        if (navItem) {
          const navLink = navItem.querySelector('a.nav-link');
          if (navLink) {
            navLink.classList.add('active', 'text-decoration-underline');
          }
        }
      }
    } catch (e) {
      console.warn('Failed to highlight active navbar item:', e);
    }
  };

  const initDeclarativeActions = () => {
    document.addEventListener('click', (event) => {
      const target = event.target as Element | null;
      if (!target) return;

      const backButton = target.closest<HTMLElement>('[data-history-back]');
      if (backButton) {
        event.preventDefault();
        window.history.back();
        return;
      }

      const clearButton = target.closest<HTMLElement>('[data-clear-grid-settings]');
      if (clearButton) {
        const message =
          clearButton.dataset.confirm ||
          'Are you sure to clear all datagrid VIEW settings? (data will NOT change)';
        if (window.confirm(message)) {
          (window as any).Attendees?.utilities?.deleteAllDevextremeSettings?.();
        }
        return;
      }

      const confirmButton = target.closest<HTMLElement>('[data-confirm-message]');
      if (confirmButton) {
        const message = confirmButton.dataset.confirmMessage;
        if (message && !window.confirm(message)) {
          event.preventDefault();
        }
      }
    });

    document.querySelectorAll('[data-strip-form-group-row] .form-group').forEach((el) => {
      el.classList.remove('row');
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      highlightActiveNavbar();
      initDeclarativeActions();
    });
  } else {
    highlightActiveNavbar();
    initDeclarativeActions();
  }
};

// Auto-initialize when imported in browser environment
initBase();
