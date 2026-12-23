import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import fx from 'devextreme/animation/fx';
import dxTagBox from 'devextreme/ui/tag_box';
import themes from 'devextreme/ui/themes';
import FilterTagBox from './FilterTagBox.vue';

const OPTIONS = [
  { slug: 'a', display_name: 'A' },
  { slug: 'b', display_name: 'B' },
];
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('FilterTagBox.vue', () => {
  let wrapper: VueWrapper<any>;
  const chosen: string[][] = [];

  const box = () => dxTagBox.getInstance(document.getElementById('filter-meets')!) as dxTagBox;
  const all = () => wrapper.find<HTMLInputElement>('input.select-all');
  const invalid = () => wrapper.find('.filter-tag-box').classes().includes('is-invalid');

  beforeEach(async () => {
    fx.off = true;
    chosen.length = 0;
    const Host = defineComponent({
      components: { FilterTagBox },
      setup() {
        const value = ref<string[]>([]);
        const pick = (v: string[]) => {
          chosen.push(v);
          value.value = v;
        };
        return { value, pick, OPTIONS };
      },
      template: `<FilterTagBox id="filter-meets" label="Meets" placeholder="Pick" :options="OPTIONS"
                   :model-value="value" initially-invalid @update:model-value="pick" />`,
    });
    wrapper = mount(Host, { attachTo: document.body });
    await settle();
  });

  // DevExtreme polls for a theme stylesheet, which there is none of: stop it before the DOM goes away.
  afterAll(async () => {
    (themes as any).setDefaultTimeout(0);
    await settle();
  });

  afterEach(() => {
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('leaves the "all" box unticked when there is nothing to choose', async () => {
    const empty = mount(FilterTagBox, {
      attachTo: document.body,
      props: { id: 'filter-none', label: 'None', placeholder: 'Pick', options: [], modelValue: [] },
    });
    await settle();
    const box = empty.find<HTMLInputElement>('input.select-all');
    box.element.click();
    await settle();
    expect(box.element.checked).toBe(false);
    empty.unmount();
  });

  it('starts invalid and unticked, and follows the choices in option order', async () => {
    expect(invalid()).toBe(true);
    expect(all().element.checked).toBe(false);

    box().option('value', ['b']);
    await settle();
    expect(invalid()).toBe(false);
    expect(all().element.checked).toBe(false);

    box().option('value', ['b', 'a']);
    await settle();
    expect(all().element.checked).toBe(true);
    expect(chosen).toEqual([['b'], ['a', 'b']]);
  });

  it('chooses everything or nothing from the "all" box, once each', async () => {
    await all().setValue(true);
    await settle();
    await all().setValue(false);
    await settle();
    expect(chosen).toEqual([['a', 'b'], []]);
    expect(invalid()).toBe(true);
    // DevExtreme's own classes survive the changes.
    expect(document.getElementById('filter-meets')!.classList.contains('dx-tagbox')).toBe(true);
  });
});
