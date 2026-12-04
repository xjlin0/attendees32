# The in-browser demo

A public demo of attendees32 on GitHub Pages: the real Django app and its Postgres database, with the golden
congregation (350 made-up people, `attendees/tests/golden`), running in the visitor's browser. Nothing a visitor
does leaves it, and there is no server of ours.

It works the way ordo's Pages demo does (vrwarp/ordo, `docs/design/26-pages-demo.md`): the app runs in a Linux
machine inside the tab (unkernel: Linux compiled to WebAssembly), resumed from a snapshot the build took, so it
never boots in the visitor's browser.

## Shape

`.github/workflows/pages.yml` builds it on every merge to `main` and publishes `site/` (Pages source: GitHub
Actions):

| Path | What |
| --- | --- |
| `/<repo>/` | `index.html` and `host.js` (`demo/src`): pick a persona, run the machine, show the app |
| `/<repo>/sw.js` | the relay: every request of the app's pages goes to the machine |
| `/<repo>/shim.js` | keeps the app's navigations below its prefix |
| `/<repo>/app/…` | the app's pages (answered by Django in the machine); `app/static/` is served by the site |
| `/<repo>/vm/` | `manifest.json`, the system image, the data disk, the snapshot, unkernel's browser files and kernel |

## Build (`demo/scripts/build-vm.mjs`, Node 24)

1. **The database, natively.** The workflow migrates and loads the golden congregation
   (`load_golden_data --seed`) into a PostGIS 17 service container and dumps it: done in the machine, this would take
   half an hour.
2. **The system image** (`demo/scripts/guest/system.sh`): Alpine boots under unkernel; apk installs Postgres 18
   with PostGIS (Alpine builds its PostGIS for 18; the dump from 17 restores into it); Python 3.10.20
   (python-build-standalone's musl build, pinned by hash) gets the requirements in `/opt/venv` (musllinux wheels
   downloaded on the host; psycopg2 compiles with clang, as this Python's flags are clang's, and opencc with GCC
   and `-fpermissive -Wno-template-body -include cstdint`, which its rapidjson and headers need on GCC 15; the
   wheels' `*-linux-gnu.so` extensions are renamed to this Python's musl suffix); the build tools, pip and the
   test suites go again; the root is written out as a tar.
3. **Packing** (`demo/scripts/guest/pack.sh`): Debian (whose `mkfs.erofs` has zstd, the compression this kernel
   reads; Alpine's has not) packs that root as an erofs image. The image is cached under a hash of its inputs (CI:
   `.cache/demo-vm`); a build that fails partway resumes on its kept disk.
4. **The snapshot** (`demo/scripts/guest/app.sh`): the image boots with a fresh data disk; the code goes to `/app`;
   `collectstatic` (the files go to the site; the machine keeps only their manifest, which is all Django reads);
   the database cluster is made on the data disk and the dump restored and analyzed; `create_demo_sessions` signs
   the personas in; gunicorn (1 worker, 4 threads) starts and is warmed with `demo/scripts/warm.json` (every request
   the demo's main pages make), so a visitor's first requests are not the machine's first; the machine is saved
   and stopped.
5. **Output:** the image, the data disk (its non-zero blocks, kwsparse) and the snapshot, both zstd (level 22,
   long-distance matching over a 64 MiB window: fzstd decodes a larger one to wrong bytes, so the build decodes
   each with fzstd and compares), unkernel's browser files, fzstd, `manifest.json` (file names carry their hashes;
   `prefix` is where the app lives, `personas` their sessions).

`DEMO_URL_PREFIX` (`/<repo>/app` in the workflow) is baked in: Django writes it into links, redirects and static
URLs (`FORCE_SCRIPT_NAME` in `config/settings/demo.py`), so the site has to be served at that path.

## In the browser (`demo/src`)

- **Start.** The page registers the service worker (reloading once on the first visit, so it is controlled), the
  visitor picks a persona (or `?as=`), the page downloads the data disk and the snapshot, decodes them with fzstd
  (no browser decodes zstd natively yet; fzstd is faster here than the browser's own gzip was), and resumes the
  machine in a Web Worker (768 MiB, 1 CPU). The data disk is imported into IndexedDB afresh on every load: every load starts
  from the build's congregation, and a visitor's changes are gone with a reload.
- **HTTP.** The service worker posts each of the app's requests to the page, which sends it to gunicorn over a raw
  HTTP/1.1 connection into the guest (unkernel `connect`) and streams the answer back. Cookies live in the page's
  jar (a service worker cannot set them): the persona's session from the manifest, then whatever Django sets.
- **Paths.** The app is at `<repo>/app/` in an iframe. Django's own URLs carry the prefix; the many paths the app
  writes out itself (API endpoints in views and scripts, menus) are root-absolute. A service worker sees every
  request its pages make whatever the URL, so those are relayed too; navigations to them (links, forms, scripts
  setting `location`) are moved below the prefix by `shim.js`.
- **Static files** come from the site, not the machine.

## Limits

- Needs JSPI: Chrome or Edge 137+, Firefox 153+, Safari 27+.
- Changes are lost on reload (no saved machines yet; ordo keeps them in IndexedDB).
- Pages are slower than on a server: everything in the machine is emulated, Django about 60 times slower than
  natively. The attendee page (about 20 requests) takes several seconds; see the measurements below.
- Signing out ends the persona's session; the golden personas' password is `golden-password-1`.
- A persona switch reloads the page, so it starts a fresh machine.

## Trying it locally

```sh
cd demo && npm ci && cd ..
# a dump of the golden congregation (Postgres with PostGIS), then:
DEMO_URL_PREFIX=/attendees32/app node demo/scripts/build-vm.mjs --db db.dump --out site   # Node 24
node demo/scripts/serve.mjs site --base /attendees32/        # http://127.0.0.1:8099/attendees32/
node demo/test/smoke.mjs site --base /attendees32/           # needs @playwright/test (npm ci at the root)
```

## Measured

A local build and the smoke test (`demo/test/smoke.mjs`, headless Chromium, the site on localhost, a 4-core server
container), 2026-11-30:

| | |
| --- | --- |
| System image (cold) | about 60 min on Alpine, most of it pip compiling opencc and psycopg2 |
| Snapshot (with the image cached) | 11 min: the app and database, two warm-up passes, then zstd (about 3 min) |
| Site | 305 MB: system image 214 MiB, snapshot 34 MiB (zstd), data disk 8.8 MiB (zstd), unkernel 13 MiB, static 36 MB |
| First load (download from localhost, import the disk, resume, first page) | 8 s |
| Roster with its people | 3–4 s |
| A search | 12 s |
| An attendee's record with the family | 18 s |
| An edit saved | 15 s |

What a visitor downloads (the snapshot, data disk and kernel up front, then what the machine reads of the system
image by range, and the pages' static files):

| | Debian, gzip (before) | Alpine, zstd |
| --- | --- | --- |
| Member persona, first visit | 105.5 MiB | 56.5 MiB |
| Organizer's whole smoke session | 113.9 MiB | 65.0 MiB |

Over a real network, and on a laptop or phone, it will be slower.
