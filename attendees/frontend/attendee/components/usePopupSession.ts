/** A popup built anew each time it opens (as the page always did), kept until it has closed. */
import { nextTick, shallowRef } from 'vue';

export function usePopupSession<T extends { visible: boolean; title: string }>() {
  // shallow: the form data and items belong to the widgets
  const current = shallowRef<(T & { session: number }) | null>(null);
  let sessions = 0;

  const patch = (changes: Partial<T>) => {
    if (current.value) current.value = { ...current.value, ...changes };
  };

  return {
    current,
    patch,
    /** Resolves once the popup's content exists. */
    start: async (session: T) => {
      current.value = { ...session, session: ++sessions };
      await nextTick();
      return current.value!.session;
    },
    isCurrent: (session: number) => current.value?.session === session,
    hide: () => patch({ visible: false } as Partial<T>),
    setVisible: (visible: boolean) => {
      if (current.value && current.value.visible !== visible) patch({ visible } as Partial<T>);
    },
    onHidden: () => {
      current.value = null;
    },
  };
}
