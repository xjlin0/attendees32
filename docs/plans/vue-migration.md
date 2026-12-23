# Front end: Vue 3

The front end is moving from jQuery to Vue 3, one page at a time. This document describes how a Vue page
is built, what each page of the app is for, and what the first migrated page, the multi-date Rosters
table (`/occasions/rosters/`), does.

## 1. Stack

- Vue 3 (`<script setup>`, TypeScript) and DevExtreme 23.2 with `devextreme-vue`, all installed from npm.
- Vite builds one bundle per page. Each `attendees/frontend/<page>/main.ts` becomes
  `attendees/static/js/bundles/<page>.bundle.js`. Vue and DevExtreme go into a shared `vendor` chunk,
  and all styles into `css/bundles/app.bundle.css`.
- Django still routes, authenticates and renders each page's shell. There is no client-side router.
- Unit tests run with Vitest (`npx vitest run`), browser tests with Playwright (`e2e/`).

## 2. How a page is built

**Template.** It extends `base_without_jquery.html` and renders an empty `#app` whose `data-*`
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

The state of each page at the commit that last changed this table.

| URL | Purpose | Front end |
|---|---|---|
| `/occasions/rosters/` | Attendance over several dates, check-in and check-out | Vue (`frontend/rosters`) |
| `/occasions/roster/` | Roster of one gathering | jQuery |
| `/occasions/gatherings/` | Gatherings | jQuery |
| `/occasions/attendances/` | All attendances | jQuery |
| `/occasions/attendance_statistics/` | Attendance statistics | jQuery |
| `/occasions/calendars/` | Calendar | jQuery |
| `/occasions/location_timeline/` | Location timeline | jQuery |
| `/occasions/<division>/<assembly>/datagrid_assembly_all_attendances/`, `/occasions/datagrid_user_organization_attendances/` | Attendance grids by assembly or person | jQuery |
| `/persons/attendees/` | All attendees | jQuery |
| `/persons/attendee/<id>` | One attendee: details, families, merge | jQuery |
| `/persons/attendingmeets/` | Activity participations | jQuery |
| `/persons/directory_print_configuration/`, `attendingmeet_print_configuration/` | Print settings | jQuery |
| `/persons/<division>/<assembly>/datagrid_assembly_all_attendings/` and `datagrid_assembly_data_attendings/` | Attendings by assembly | jQuery |

Reports and print previews, account pages and error pages are server-rendered.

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
- "Export selected rows" writes the header and the totals, without the selected rows.
