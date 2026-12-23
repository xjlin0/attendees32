import { describe, it, expect } from 'vitest';
import { isProxy } from 'vue';
import { mount } from '@vue/test-utils';
import { DxDataGrid } from 'devextreme-vue/data-grid';
import { unproxyTemplateBus } from './unproxyTemplateBus';

describe('unproxyTemplateBus', () => {
  // fails if a devextreme-vue upgrade moves the bus: then check whether the workaround is still needed
  it('replaces the reactive event bus of a Dx component by the plain object', () => {
    const wrapper = mount(DxDataGrid);
    const component = wrapper.vm as any;
    expect(isProxy(component.$data.eventBus)).toBe(true);
    unproxyTemplateBus(component);
    expect(isProxy(component.$data.eventBus)).toBe(false);
    expect(typeof component.$data.eventBus.fire).toBe('function');
    wrapper.unmount();
  });
});
