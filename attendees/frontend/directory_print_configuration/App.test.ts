import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { keptValues } from './directoryForm';

const dataset = { pdfUrl: '/persons/directory_report/', canPrint: 'true', currentMonth: '2026 December' };

const render = () => mount(App, { props: { dataset }, attachTo: document.body });
const input = (id: string) => document.getElementById(id) as HTMLInputElement;

describe('directory print configuration', () => {
  beforeEach(() => {
    window.history.replaceState(null, '');
    document.body.innerHTML =
      '<script type="application/json" id="directory-divisions">[{"id":1,"display_name":"Chinese"}]</script>';
  });
  afterEach(() => vi.restoreAllMocks());

  it('leaves a number as it was typed, so the report gets the same characters', async () => {
    const app = render();
    for (const id of ['page-breaks-before-index', 'index-row-per-page']) {
      input(id).value = '05';
      input(id).dispatchEvent(new Event('input'));
      await app.vm.$nextTick();
      expect(input(id).value).toBe('05');
    }
    app.unmount();
  });

  it('keeps the answers when they are committed, not on every keystroke', async () => {
    const app = render();
    const replace = vi.spyOn(window.history, 'replaceState');
    const header = input('directory-header');
    header.value = 'CFCCH';
    header.dispatchEvent(new Event('input'));
    await app.vm.$nextTick();
    expect(replace).not.toHaveBeenCalled();
    header.dispatchEvent(new Event('change', { bubbles: true }));
    expect(keptValues().directoryHeader).toBe('CFCCH');
    app.unmount();
  });

  it('keeps what was typed but never committed when the page is left', () => {
    const app = render();
    input('index-header').value = 'Unsent';
    input('index-header').dispatchEvent(new Event('input'));
    window.dispatchEvent(new Event('pagehide'));
    expect(keptValues().indexHeader).toBe('Unsent');
    app.unmount();
  });
});
