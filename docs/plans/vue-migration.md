# Front end: Vue 3

The front end is Vue 3. Every page that runs script has moved off jQuery. This document describes how a Vue
page is built, what each page of the app is for, and the multi-date Rosters table (`/occasions/rosters/`)
in detail.

## 1. Stack

- Vue 3 (`<script setup>`, TypeScript) and DevExtreme 23.2 with `devextreme-vue`, all installed from npm.
- Vite builds one bundle per page. Each `attendees/frontend/<page>/main.ts` becomes
  `attendees/static/js/bundles/<page>.bundle.js`. Vue and DevExtreme go into a shared `vendor` chunk,
  and all styles into `css/bundles/app.bundle.css`.
- Django still routes, authenticates and renders each page's shell. There is no client-side router.
- Unit tests run with Vitest (`npx vitest run`), browser tests with Playwright (`e2e/`).

## 2. How a page is built

**Template.** It extends `base.html` and renders an empty `#app` whose `data-*`
attributes carry the endpoints and permission flags. Mounting replaces everything inside `#app`, so
`{% csrf_token %}` and `json_script` blocks stay outside it. The bundle is loaded as
`type="module"` in `extra_head`.

**Entry.** `main.ts` calls `mountPage(App)`. The root component receives the element's `data-*`
attributes as the `dataset` prop.

**Shared code** (`attendees/frontend/shared/`):

| File | Job |
|---|---|
| `page.ts` | `mountPage`; loads everything below that every page needs |
| `base.ts` | timezone cookie and highlighted menu item |
| `utilities.ts` | `window.Attendees.utilities`: sessionStorage keys, grade names, time rules, `editingEnabled` |
| `dx.ts` | DevExtreme theme and `window.DevExpress` (used by the browser tests) |
| `http.ts` | `request()`, which sends `X-Requested-With` and CSRF and form-encodes as jQuery did |
| `unload-shim.ts` | turns DevExtreme's `unload` listeners into `pagehide` |
| `NearestNeighbors.vue`, `AttendeeMerge.vue` | popups used by more than one page |
| `site/main.ts` | the little that runs on pages without their own bundle |

**Rules.** Vue owns markup and state. DevExtreme widgets are `devextreme-vue` components; options built
at run time (grid columns, summaries, form items) are passed as data. Cell and item templates are slots.
Rules that need no DOM live in plain `.ts` modules with tests beside them. No jQuery (a pytest scan,
`attendees/tests/test_no_jquery_static.py`, enforces this), no `innerHTML` where a template works.

Two things to know about `devextreme-vue`:

- Name an editor only by `editorType` (runtime-built form items) and it is not bundled. Import it, for
  example `import 'devextreme/ui/date_box';`.
- Version 23.2 keeps its template event bus reactive, which makes repainting thousands of cell templates
  very slow. `rosters/composables/unproxyTemplateBus.ts` works around it for the rosters grid.

## 3. Pages

| Page | Purpose | Bundle (`attendees/frontend/`) |
|---|---|---|
| `/occasions/rosters/` | Attendance over several dates, check-in and check-out | `rosters` |
| `/occasions/roster/` | Roll call of one gathering | `roll_call` |
| `/occasions/gatherings/` | Gatherings | `gatherings` |
| `/occasions/attendances/` | All attendances | `attendances` |
| `/occasions/attendance_statistics/` | Attendance statistics | `attendance_statistics` |
| `/occasions/calendars/` | Calendar | `calendars` |
| `/occasions/location_timeline/` | Location timeline | `location_timeline` |
| `/occasions/datagrid_user_organization_attendances/` | One person’s attendances | `personal_attendances` |
| `/occasions/<division>/<assembly>/datagrid_assembly_all_attendances/` | Attendances by assembly | `datagrid_assembly_all_attendances` |
| `/persons/attendees/` | All attendees | `attendees-list` |
| `/persons/attendee/<id>` | One attendee: details, families, merge | `attendee` |
| `/persons/attendingmeets/` | Activity participations | `attendingmeets` |
| `/persons/directory_print_configuration/` | Directory print settings | `directory_print_configuration` |
| `/persons/attendingmeet_print_configuration/` | Envelope and report settings | `attendingmeet_print_configuration` |
| `/persons/<division>/<assembly>/datagrid_assembly_all_attendings/` | Attendings by assembly | `datagrid_assembly_all_attendings` |
| `/persons/<division>/<assembly>/datagrid_assembly_data_attendings/` | Attendings data by assembly | `datagrid_assembly_data_attendings` |
| The participation report | Pausing members on the printed report | `attendingmeet_report` |
| Sign-in and account pages | Naming passkeys | `allauth_keyname` |
| Django admin user list | Database backup | `database_backup` |
| Every other page | Timezone cookie, highlighted menu item | `site` |

Reports, print previews and error pages are otherwise server-rendered. The GitHub Pages demo
(`.github/workflows/pages.yml`) runs `npm run build` before it copies the tree, because bundles are not
committed.

## 4. Rosters (`/occasions/rosters/`)

### 4.1 Layout of the code (`attendees/frontend/rosters/`)

```
App.vue                       wires the parts together and starts polling
components/RostersFilterForm  date range, meets, Photo and Siblings (DxForm)
components/RostersGrid        the DxDataGrid: columns, data source, export, reset, locate
components/cells/             attendee, grade, team/character, attendance and header cells
components/ColumnHighlight    shades the chosen gathering column
components/Newcomer*          "last added" footer pill and its card
components/SignaturePopup     signature pad
components/AttendingMeet*     enrollment dialog
components/AddAttendeeModal   search first, then register a new attendee
composables/*.ts              requests (use*.ts) and pure rules (attendance, gridColumns,
                              rosterFilter, gatherings, attendingMeets, contacts), with tests
```

### 4.2 What it does

- **Filter.** From and To (at most five years apart), one or more meets, Photo and Siblings. With one
  meet selected its schedule is shown under the box. Choices are remembered in
  `sessionStorage.rostersListViewOpts`.
- **Grid.** Attendees down, gatherings across, paged, sorted, grouped and searched on the server.
  Column arrangement is kept in `sessionStorage.rostersListView`. Grade shows by default for meets whose
  settings show the school grade, unless the user has chosen otherwise in the column chooser.
- **Attendance.** Check In, then Out. Meets may require a signature at check-in or check-out. Undoing a
  signed record asks first. Header and footer counts follow.
- **Inline edits.** Grade, team and character are changed by clicking the value.
- **Enrollment dialog.** Opened from the attendee's name: one tab per enrollment, Save and End.
- **Add attendee.** Search by name, phone, email or guardian first. If nobody matches, register one or
  several attendees with companions, and check them in. The newcomer shows in the footer, from where
  they can be located in the grid. The gathering preselected is the highlighted column, else the
  ongoing or latest one that already exists. Changing the target meet starts the search over.
- **Polling.** Every 15 seconds while a shown gathering runs (15 minutes before start to 15 minutes
  after finish), unless the tab is hidden or `Attendees.utilities.editingEnabled` is set (signature,
  enrollment or add-attendee popup open, or a check-in in flight).
- **Export and reset.** Excel export of the shown or selected rows. A toolbar button resets sorting,
  grouping, columns and filter after a confirmation.
- **Permissions.** Users who may not write see "Editing forbidden", no add button and no inline editors.
  The Check In and Out buttons and the enrollment dialog stay; the server decides what it accepts.

### 4.3 Server side

| Endpoint | Used for |
|---|---|
| `GET /occasions/api/organization_meet_rosters/` | gathering columns and a page of attendee rows |
| `POST`/`PATCH /occasions/api/organization_meet_character_attendances/` | check-in, check-out, undo |
| `PATCH /persons/api/datagrid_data_attendee/<id>/` | grade |
| `POST`/`PATCH /persons/api/datagrid_data_attendingmeet/` | team, character, enrollments |
| `GET /persons/api/search_attendees_for_roster/` | search before adding |
| `POST /persons/api/fast_onboard_attendee/` | register, enrol and check in, in one transaction |

- Users who cannot see all of the organisation's attendees only search within their own families.
- Search matches phone digits, several words, traditional and simplified Chinese, romanisation and, by
  `pg_trgm` similarity, small typos. A paused enrollment cannot be re-joined from the roster.
- A child registered without a companion gets `infos["special"]["check_in"]` on the enrollment, shown as
  a red warning by the name. Adding a parent to the family clears it (`persons/signals.py`).
- A birthday without a year is stored as `estimated_birthday` in year 1800.

## 5. Known gaps

These behave as they did before the Rosters page was moved to components:

- Polling refreshes totals but not the check-in buttons of gatherings (DevExtreme `repaintChangesOnly`
  skips columns without a data field).
- A gathering that does not exist yet keeps its 100px column after check-in, so "Out" is clipped until
  the next load (its column name contains colons, which `columnOption` reads as a selector).
- With two meets selected, the first click on a team or character value can close its list at once.
- A first check-in that requires a signature fails on the server: `AttendanceSerializer` handles
  `encoded_file` on update only.

Elsewhere, kept as the jQuery pages behaved:

- The calendar opens empty until the view or date changes (the first request has no start or end).
- On attendance statistics, "Till" is saved under one storage key and read from another.
- The assembly grids show the first 20 rows only.
- On the participation report, a member unpaused and then edited keeps category 27 until reload, and a
  refused save still shows the member as unpaused.
- Unticking "Show paused participations" sends `showPaused=false`, which the server reads as true.
- `series_gatherings` and `series_attendances` answer 500 for meets without `generate_attendance`.
- DevExtreme logs warning W0019 because no licence key is configured.
