/**
 * Every page's entry starts here: `mountPage(App)` mounts the page's root component on `#app`,
 * handing it the element's data-* attributes (the endpoints and flags Django renders) as `dataset`.
 */
import './unload-shim';
import './base';
import './utilities';
import './dx';
import './common.css';
import { createApp, type Component } from 'vue';

export function mountPage(root: Component, selector = '#app') {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const app = createApp(root, { dataset: { ...el.dataset } });
  app.mount(el);
  return app;
}
