import { markRaw, toRaw } from 'vue';

/**
 * devextreme-vue (23.2) keeps the event bus of its rendered templates in `data()`, which makes the
 * bus and its handler list deeply reactive: removing a template then walks a proxied array, so
 * repainting a grid with a few thousand template cells takes many seconds (quadratic). This puts the
 * same object back unproxied. Call it once the component is mounted, before it renders a template.
 * `component` is the template ref of the Dx component.
 */
export const unproxyTemplateBus = (component: any): void => {
  if (component?.$data?.eventBus) component.$data.eventBus = markRaw(toRaw(component.$data.eventBus));
};
