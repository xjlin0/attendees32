import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import fx from 'devextreme/animation/fx';
import dxForm from 'devextreme/ui/form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import AttendancesGrid from './components/AttendancesGrid.vue';

const exportDataGrid = vi.hoisted(() => vi.fn(async (_options: Record<string, any>) => undefined));
vi.mock('devextreme/excel_exporter', () => ({ exportDataGrid }));
vi.mock('exceljs', () => ({
  default: {
    Workbook: class {
      xlsx = { writeBuffer: async () => new ArrayBuffer(0) };
      addWorksheet = () => ({});
    },
  },
}));
vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

const endpoints = {
  meetsEndpointBySlug: '/meets/',
  categoriesEndpoint: '/categories/',
  charactersEndpoint: '/characters/',
  teamsEndpoint: '/teams/',
  gatheringsEndpoint: '/gatherings/',
  attendanceStatsEndpoint: '/stats/',
};

let wrapper: VueWrapper<any>;

beforeEach(() => {
  fx.off = true;
  window.sessionStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"data":[],"totalCount":0}', { headers: { 'content-type': 'application/json' } })),
  );
});

// Not unmounted: the page never is, and happy-dom trips over the form's template fragments.
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('the meets box, which is a form template', () => {
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await flushPromises();
  };
  const form = () => dxForm.getInstance(wrapper.element.parentElement!.querySelector('.dx-form')!) as any;
  const requiredMessages = () =>
    form()
      .validate()
      .validators.filter((v: any) => v.element().closest('.selected-meets'))
      .flatMap((v: any) => v.option('validationRules').map((rule: any) => rule.message));
  const labelled = () => {
    const label = document.querySelector('.selected-meets label.dx-field-item-label')!;
    return document.querySelector('.selected-meets input.dx-texteditor-input')!.id === label.getAttribute('for');
  };

  it('keeps its message and its label after DxForm lays out again', async () => {
    wrapper = mount(App, { props: { dataset: endpoints }, attachTo: document.body });
    await settle();
    expect(requiredMessages()).toEqual(['Required']);
    expect(labelled()).toBe(true);

    form().repaint(); // what crossing a screen-size breakpoint does
    await settle();
    expect(requiredMessages()).toEqual(['Required']);
    expect(labelled()).toBe(true);
  });
});

describe('export', () => {
  it('writes the sheet without filter arrows, as before', async () => {
    wrapper = mount(AttendancesGrid, { props: { load: async () => ({ data: [], totalCount: 0 }) } });
    wrapper.findComponent(DxDataGrid).vm.$emit('exporting', { component: {}, selectedRowsOnly: true });
    await vi.waitFor(() => expect(exportDataGrid).toHaveBeenCalled());
    const [options] = exportDataGrid.mock.calls[0];
    expect(options.selectedRowsOnly).toBe(true);
    expect(options.autoFilterEnabled).toBeUndefined();
  });
});
