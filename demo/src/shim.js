/**
 * In the demo's app pages (sw.js adds it): keeps navigations below the app's prefix. Django writes its own links
 * with the prefix, but the app also has paths written out in templates, the menus stored in the database and its
 * scripts (`/persons/attendee/…`), which would leave the demo: links, forms, window.open and the page's own
 * navigations (the Navigation API) to such a path go to the same path below the prefix instead.
 */
(() => {
  const me = document.currentScript;
  const app = me?.dataset.app;
  const scope = me?.dataset.scope;
  if (!app || !scope) return;
  const fix = (href) => {
    if (href == null || href === '') return href;
    const url = new URL(String(href), location.href);
    if (url.origin !== location.origin || url.pathname.startsWith(scope)) return null;
    url.pathname = app + url.pathname;
    return url.href;
  };
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      const to = a && fix(a.getAttribute('href'));
      if (to) a.href = to;
    },
    true,
  );
  document.addEventListener(
    'submit',
    (e) => {
      const form = e.target;
      const to = form instanceof HTMLFormElement && fix(form.getAttribute('action') ?? '');
      if (to) form.action = to;
    },
    true,
  );
  const open = window.open;
  window.open = (url, ...rest) => open.call(window, fix(url) ?? url, ...rest);
  // `location = '/persons/…'` and the like: cancel, and go below the prefix instead (GET navigations only).
  window.navigation?.addEventListener('navigate', (e) => {
    const to = fix(e.destination?.url);
    if (to && e.cancelable && !e.formData && e.destination.sameDocument === false) {
      e.preventDefault();
      location.assign(to);
    }
  });
})();
