/**
 * The print configuration pages lock their buttons while the server renders the document.
 * Coming back with the browser's Back button must unlock them again.
 */
import { onBeforeUnmount, onMounted } from 'vue';

export function isBackNavigation(event?: { persisted?: boolean }): boolean {
  if (event?.persisted) return true;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return entry?.type === 'back_forward';
}

export function useBackNavigation(callback: () => void) {
  const onPageShow = (event: PageTransitionEvent) => {
    if (isBackNavigation(event)) callback();
  };
  onMounted(() => window.addEventListener('pageshow', onPageShow));
  onBeforeUnmount(() => window.removeEventListener('pageshow', onPageShow));
}
