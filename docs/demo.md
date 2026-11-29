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
2. **The system image** (`demo/scripts/guest/system.sh`): Debian 13 boots under unkernel; apt installs Postgres 17
   with PostGIS; Python 3.10.12 (python-build-standalone, pinned by hash) gets the requirements in `/opt/venv`
   (wheels for linux aarch64 downloaded on the host; psycopg2 and opencc compile in the guest with GCC 12, as GCC 14
   rejects opencc's rapidjson); the build tools go again; the root is packed as a zstd erofs image (the compression
   this kernel reads). It is cached under a hash of its inputs (CI: `.cache/demo-vm`); a build that fails partway
   resumes on its kept disk.
3. **The snapshot** (`demo/scripts/guest/app.sh`): the image boots with a fresh data disk; the code goes to `/app`;
   `collectstatic` (the files also go to the site); the dump is restored and analyzed; `create_demo_sessions` signs
   the personas in; gunicorn (1 worker, 4 threads) starts and is warmed with `demo/scripts/warm.json` (every request
   the demo's main pages make), so a visitor's first requests are not the machine's first; the machine is saved
   and stopped.
4. **Output:** the image, the data disk (its non-zero blocks, kwsparse, gzip), the snapshot (gzip), unkernel's
   browser files, `manifest.json` (file names carry their hashes; `prefix` is where the app lives, `personas` their
   sessions).

`DEMO_URL_PREFIX` (`/<repo>/app` in the workflow) is baked in: Django writes it into links, redirects and static
URLs (`FORCE_SCRIPT_NAME` in `config/settings/demo.py`), so the site has to be served at that path.

## In the browser (`demo/src`)

- **Start.** The page registers the service worker (reloading once on the first visit, so it is controlled), the
  visitor picks a persona (or `?as=`), the page downloads the data disk and the snapshot and resumes the machine in
  a Web Worker (768 MiB, 1 CPU). The data disk is in memory: every load starts from the build's congregation, and a
  visitor's changes are gone with the tab.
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
container), 2026-11-29:

| | |
| --- | --- |
| System image (cold) | 62 min: apt 5, Python 3, pip 49 (opencc and psycopg2 compile), packing 5 |
| Snapshot (with the image cached) | 10 min: the app and database 3, two warm-up passes 5, the snapshot and output 1.5 |
| Site | 539 MB: system image 409 MiB, snapshot 53 MiB (gzip), data disk 29 MiB (gzip), unkernel 13 MiB, static 36 MB |
| First load (download from localhost, import the disk, resume, first page) | 9 s |
| Roster with its people | 3–4 s |
| A search | 9–11 s |
| An attendee's record with the family | 21 s |
| An edit saved | 17 s |

A visitor downloads about 95 MB before the first page (snapshot, data disk, kernel), plus what the machine reads
of the system image by range. Over a real network, and on a laptop or phone, it will be slower.
