/**
 * What the two scheduler pages (calendars and location timeline) share.
 */
import CustomStore from 'devextreme/data/custom_store';
import { request } from './http';
import { debounce } from './utilities';

/** "allDay:" at the start of a description is the magic word for a full day event. */
export function markAllDay<T extends { description?: string | null; allDay?: boolean }>(occurrences: T[]): T[] {
  occurrences.forEach((o) => {
    if (o.description && o.description.startsWith('allDay:')) o.allDay = true;
  });
  return occurrences;
}

/**
 * The query for the period the scheduler shows. `scheduler` is null while the widget is still
 * being created, and the dates are then sent empty.
 */
export function occurrenceParams(
  scheduler: any,
  loadOptions: any = {},
  extra: Record<string, any> = {},
): Record<string, any> {
  const params: Record<string, any> = {
    take: 9999,
    start: scheduler ? scheduler.getStartViewDate().toISOString() : null,
    end: scheduler ? scheduler.getEndViewDate().toISOString() : null,
    ...extra,
  };
  if (loadOptions.searchValue) {
    params.searchValue = loadOptions.searchValue;
    params.searchOperation = loadOptions.searchOperation;
    params.searchExpr = loadOptions.searchExpr;
  }
  return params;
}

export function occurrenceStore(endpoint: string, params: (loadOptions: any) => Record<string, any>) {
  return new CustomStore({
    key: 'id',
    load: async (loadOptions: any) => markAllDay((await request(endpoint, { data: params(loadOptions) })).data),
    byKey: (key: any) => request(`${endpoint}${key}/`),
  });
}

export function paintAppointment(e: any): void {
  if (e.appointmentData?.color) e.appointmentElement.style.backgroundColor = e.appointmentData.color;
}

export const isNarrow = (): boolean => window.innerWidth < 425;

/** Switch the view buttons to a drop-down on narrow windows. Returns how to stop. */
export function watchViewSwitcher(scheduler: () => any): () => void {
  const onResize = debounce(250, () => scheduler()?.option('useDropDownViewSwitcher', isNarrow()));
  window.addEventListener('resize', onResize);
  return () => window.removeEventListener('resize', onResize);
}
