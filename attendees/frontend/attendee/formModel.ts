/** What the form shows besides the record itself; kept by App.vue, drawn inside the form's slots. */
import type { AttendingButton } from './logic/attendings';
import type { PlaceLine } from './logic/places';
import type { FamilyButton } from './components/FamilyButtons.vue';

export interface FormModel {
  lines: PlaceLine[];
  familyButtons: FamilyButton[];
  attendingButtons: AttendingButton[];
  /** Past categories already granted: their "add" buttons are hidden. */
  grantedPasts: number[];
}
