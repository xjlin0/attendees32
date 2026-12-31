import { describe, it, expect, vi, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import fx from 'devextreme/animation/fx';
import DirectoryPreview from './DirectoryPreview.vue';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

// DevExtreme polls for its stylesheet for 15 s, past the end of jsdom; this marker tells it the theme is in.
vi.hoisted(() => {
  const style = document.createElement('style');
  style.textContent = '.dx-theme-marker { font-family: "dx.generic.light"; }';
  document.head.appendChild(style);
});

describe('DirectoryPreview', () => {
  it('shows each preview inside the popup, or says it cannot', async () => {
    fx.off = true;
    const reply = (html: string) => new Response(html, { headers: { 'content-type': 'text/html' } });
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(reply('<div class="family">Lee</div>'))
        .mockResolvedValueOnce(reply('<div class="family">Chan</div>'))
        .mockRejectedValueOnce(new TypeError('offline')),
    );
    document.body.innerHTML = '<div class="dataAttendees"></div>';
    const wrapper = mount(DirectoryPreview, { attachTo: document.body.appendChild(document.createElement('div')) });
    const shown = () => document.querySelector('.dataAttendees .dx-popup-content #scroll-view')?.textContent;
    const title = () => document.querySelector('.dx-popup-title')?.textContent;

    await wrapper.vm.open('/persons/directory_preview/1', 'Ann Lee');
    await vi.waitFor(() => expect(shown()).toContain('Lee'));
    expect(title()).toContain('Directory preview for Ann Lee');

    await wrapper.vm.open('/persons/directory_preview/2', 'Bo Chan');
    await vi.waitFor(() => expect(shown()).toContain('Chan'));
    expect(document.querySelectorAll('.family')).toHaveLength(1);

    await wrapper.vm.open('/persons/directory_preview/3', 'Cy');
    await vi.waitFor(() => expect(shown()).toContain('Sorry the preview cannot be loaded'));
    expect(wrapper.emitted('busy')).toEqual([[true], [false], [true], [false], [true], [false]]);
    wrapper.unmount();
  });

  it('keeps the latest preview when an earlier answer arrives after it', async () => {
    fx.off = true;
    const reply = (html: string) => new Response(html, { headers: { 'content-type': 'text/html' } });
    let answerFirst!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
        .mockResolvedValueOnce(reply('<div class="family">Chan</div>')),
    );
    document.body.innerHTML = '<div class="dataAttendees"></div>';
    const wrapper = mount(DirectoryPreview, { attachTo: document.body.appendChild(document.createElement('div')) });

    const first = wrapper.vm.open('/persons/directory_preview/1', 'Ann Lee');
    await wrapper.vm.open('/persons/directory_preview/2', 'Bo Chan');
    answerFirst(reply('<div class="family">Lee</div>'));
    await first;

    await vi.waitFor(() => expect(document.querySelector('#scroll-view')?.textContent).toContain('Chan'));
    expect(document.querySelector('.dx-popup-title')?.textContent).toContain('Bo Chan');
    expect(document.querySelectorAll('.family')).toHaveLength(1);
    expect(wrapper.emitted('busy')).toEqual([[true], [true], [false], [false]]);
    wrapper.unmount();
  });

  it.each(['data:text/html,<img src=x onerror=alert(1)>', 'https://evil.example/', '//evil.example/persons/directory_preview/',
    '/persons/directory_preview/../../media/'])('does not load %s', async (url) => {
    fx.off = true;
    const fetching = vi.fn();
    vi.stubGlobal('fetch', fetching);
    document.body.innerHTML = '<div class="dataAttendees"></div>';
    const wrapper = mount(DirectoryPreview, { attachTo: document.body.appendChild(document.createElement('div')) });
    await wrapper.vm.open(`${url}1`, 'Ann Lee');
    await vi.waitFor(() => expect(document.querySelector('#scroll-view')?.textContent).toContain('cannot be loaded'));
    expect(fetching).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
