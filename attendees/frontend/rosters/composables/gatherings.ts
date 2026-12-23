/** Choosing and labelling the gathering an attendee is added to. */
import { Gathering } from '../types';

const time = (value?: string) => (value ? new Date(value).getTime() : NaN);

/** Value of a gathering in the dropdown; a gathering that does not exist yet is keyed by its start. */
export const gatheringOptionValue = (g: Gathering | null): string | null => {
  if (g?.id) return String(g.id);
  return g?.start ? `start_${g.start}` : null;
};

/** The ongoing gathering, else the next one to start, else the latest past one. */
export const getUpcomingOrOngoingGathering = (gatherings: Gathering[], now = Date.now()): Gathering | null => {
  if (!gatherings || gatherings.length === 0) return null;
  const ongoing = gatherings.find((g) => {
    const start = time(g.start);
    if (isNaN(start)) return false;
    const finish = time(g.finish);
    return start <= now && now <= (isNaN(finish) ? start + 2 * 60 * 60 * 1000 : finish);
  });
  if (ongoing) return ongoing;

  const upcoming = gatherings.filter((g) => time(g.start) > now).sort((a, b) => time(a.start) - time(b.start));
  if (upcoming.length > 0) return upcoming[0];

  const past = gatherings.filter((g) => time(g.start) <= now).sort((a, b) => time(b.start) - time(a.start));
  return past[0] || gatherings[0];
};

/**
 * Preselection when the popup opens. Gatherings which already exist are preferred, so an attendee
 * added on a weekday joins the last gathering rather than one that has not been created yet.
 */
export const defaultGatheringValue = (existing: Gathering[], all: Gathering[], now = Date.now()): string | null => {
  const preferred = getUpcomingOrOngoingGathering(existing, now);
  if (preferred && all.some((g) => String(g.id) === String(preferred.id))) return String(preferred.id);
  return gatheringOptionValue(getUpcomingOrOngoingGathering(all, now));
};

/** "2026-12-20 (Sun) 09:15 - name" in the browser's time zone. */
export const formatGatheringOption = (g: Gathering): string => {
  const date = new Date(g.start as string);
  if (isNaN(date.getTime())) return g.display_name || `Gathering #${g.id}`;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
  const pad = (n: number) => String(n).padStart(2, '0');
  const label = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} (${day}) ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return g.display_name ? `${label} - ${g.display_name}` : label;
};
