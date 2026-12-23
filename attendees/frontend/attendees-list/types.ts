/** An activity of the organization, as the page view puts it in #organization-available-meets. */
export interface Meet {
  id: number;
  slug: string;
  display_name: string;
  assembly_name: string;
  major_character: number | null;
  audience_editable: boolean;
  infos__preview_url: string | null;
  infos__active_category: number | string | null;
}

/** One of the row's current participations (the `attendingmeets` aggregate of the grid endpoint). */
export interface RowAttendingMeet {
  attendingmeet_id: number;
  meet_slug: string;
  attendingmeet_note: string | null;
  attendingmeet_category: number;
}

export interface FolkCity {
  locality__name: string | null;
  address__raw: string | null;
  places__id: string | null;
}

export interface AttendeeRow {
  id: string;
  deathday: string | null;
  infos: { names: { original: string }; contacts?: Record<string, string | null> };
  attendingmeets?: RowAttendingMeet[];
  folkcities?: FolkCity[];
  [key: string]: any;
}

export interface Categories {
  scheduled: number;
  paused: number;
}

/** What the activity cell of one attendee shows: its checkbox and the text beside it. */
export interface MeetCell {
  checked: boolean;
  text: string;
  /** The AttendingMeet; only a cell with one can be paused and resumed by double-clicking. */
  id?: number;
  category?: number;
  previousCategory?: number;
  role?: string;
  cssClass?: string;
  title?: string;
  /** Set on cells that open the directory preview when clicked. */
  previewUrl?: string;
  background?: string;
}

/** Answer of PUT default_attendingmeets. */
export interface JoinResult {
  meet__display_name: string;
  id: number;
  category: number;
  preview_url?: string;
  infos__note?: string;
}

/** The part of the PATCH datagrid_data_attendingmeet answer that the cell reads. */
export interface PatchResult {
  category: number;
  infos: { note?: string | null };
}
