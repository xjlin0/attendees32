/**
 * The demo's host (docs/demo.md): runs attendees32 in this tab. A Linux machine (unkernel) in a Web Worker
 * resumes the build's snapshot, in which Postgres and gunicorn are already up and warmed; the app is shown in an
 * iframe below the app's prefix, and the service worker (sw.js) hands every request of it here, where it goes to
 * Django over a raw HTTP/1.1 connection into the guest.
 *
 * - The machine's data disk is the build's, imported into IndexedDB afresh on every load (a restore needs a disk
 *   it can identify): every load starts from the build's congregation, and a visitor's changes go with a reload.
 *   One tab of a browser runs the machine (a Web Lock); a second one is told so.
 * - Cookies live in this page's jar, not the browser's: a service worker cannot set them on its responses. The
 *   persona a visitor picks is a session the build made (create_demo_sessions), so nobody signs in.
 */
import {
  checkSupport, createKernel, decodeSnapshot, importDataDisk, openDataDisk, openDistroDisk, resetDataDisk,
} from './vm/unkernel/web.mjs';
// The data disk and the snapshot are zstd (the build checks fzstd decodes them); no browser decodes it natively yet.
import { decompress as unzstd } from './vm/fzstd/index.mjs';

const DROP_REQUEST = new Set([
  'host', 'connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'content-length', 'upgrade', 'te',
  'trailer', 'cookie', 'origin', 'accept-encoding',
]);
const DROP_RESPONSE = new Set(['connection', 'keep-alive', 'transfer-encoding', 'trailer', 'upgrade', 'set-cookie']);
const DISK_STORE = 'attendees-demo';
const OWNER_LOCK = 'attendees-demo-machine';
const enc = new TextEncoder();
const dec = new TextDecoder();
const $ = (id) => document.getElementById(id);
const t0 = performance.now();
const log = (...a) => console.debug(`[demo ${(performance.now() - t0).toFixed(0)} ms]`, ...a);

function status(text, frac) {
  $('status').textContent = text;
  const bar = $('bar');
  bar.hidden = frac === undefined;
  if (frac !== undefined) bar.value = frac;
}

async function download(url, onFrac) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${url}: HTTP ${r.status}`);
  const total = Number(r.headers.get('content-length') ?? 0);
  const reader = r.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.byteLength;
    if (total) onFrac?.(Math.min(1, got / total));
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// ---------------------------------------------------------------- HTTP/1.1 into the guest

/** Bytes read from a guest socket on demand. */
class ByteReader {
  constructor(reader) {
    this.r = reader;
    this.buf = new Uint8Array(0);
    this.done = false;
  }
  async more() {
    if (this.done) return false;
    const { value, done } = await this.r.read();
    if (done) {
      this.done = true;
      return false;
    }
    const n = new Uint8Array(this.buf.byteLength + value.byteLength);
    n.set(this.buf);
    n.set(value, this.buf.byteLength);
    this.buf = n;
    return true;
  }
  async head() {
    for (;;) {
      for (let i = 0; i + 3 < this.buf.byteLength; i++)
        if (this.buf[i] === 13 && this.buf[i + 1] === 10 && this.buf[i + 2] === 13 && this.buf[i + 3] === 10) {
          const h = dec.decode(this.buf.subarray(0, i));
          this.buf = this.buf.subarray(i + 4);
          return h;
        }
      if (this.buf.byteLength > 65536) throw new Error('guest HTTP: header too large');
      if (!(await this.more())) return null;
    }
  }
  async line() {
    for (;;) {
      for (let i = 0; i + 1 < this.buf.byteLength; i++)
        if (this.buf[i] === 13 && this.buf[i + 1] === 10) {
          const l = dec.decode(this.buf.subarray(0, i));
          this.buf = this.buf.subarray(i + 2);
          return l;
        }
      if (!(await this.more())) throw new Error('guest HTTP: connection closed in a chunk header');
    }
  }
  async *exactly(n) {
    while (n > 0) {
      if (this.buf.byteLength === 0 && !(await this.more())) throw new Error('guest HTTP: connection closed early');
      const take = Math.min(n, this.buf.byteLength);
      yield this.buf.slice(0, take);
      this.buf = this.buf.subarray(take);
      n -= take;
    }
  }
  async *rest() {
    if (this.buf.byteLength) yield this.buf.slice();
    this.buf = new Uint8Array(0);
    while (await this.more()) {
      yield this.buf.slice();
      this.buf = new Uint8Array(0);
    }
  }
}

function parseHead(head) {
  const lines = head.split('\r\n');
  const m = /^HTTP\/1\.[01] (\d{3}) ?(.*)$/.exec(lines[0] ?? '');
  if (!m) throw new Error(`guest HTTP: bad status line ${JSON.stringify(lines[0])}`);
  const headers = [];
  for (const l of lines.slice(1)) {
    const c = l.indexOf(':');
    if (c > 0) headers.push([l.slice(0, c).trim().toLowerCase(), l.slice(c + 1).trim()]);
  }
  return { status: Number(m[1]), statusText: m[2] ?? '', headers };
}

/** The page's cookie jar: what Django sets (session, CSRF token), sent with every request into the guest. */
const jar = new Map();
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
function takeCookies(headers) {
  for (const [k, v] of headers) {
    if (k !== 'set-cookie') continue;
    const [pair, ...attrs] = v.split(';');
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const gone = attrs.some((a) => {
      const [ak, av] = a.split('=').map((s) => s.trim().toLowerCase());
      return (ak === 'max-age' && Number(av) <= 0) || (ak === 'expires' && Date.parse(av ?? '') < Date.now());
    });
    if (gone || value === '' || value === '""') jar.delete(name);
    else jar.set(name, value);
  }
}

async function guestHttp(kernel, port, method, path, headers, body) {
  const sock = await kernel.connect(port);
  const lines = [`${method} ${path} HTTP/1.1`, `Host: localhost:${port}`, 'Connection: close'];
  for (const [k, v] of headers) if (!DROP_REQUEST.has(k.toLowerCase())) lines.push(`${k}: ${v}`);
  if (jar.size) lines.push(`Cookie: ${cookieHeader()}`);
  if (body || !['GET', 'HEAD'].includes(method)) lines.push(`Content-Length: ${body?.byteLength ?? 0}`);
  const w = sock.writable.getWriter();
  await w.write(enc.encode(`${lines.join('\r\n')}\r\n\r\n`));
  if (body?.byteLength) await w.write(body);
  w.releaseLock();
  const reader = new ByteReader(sock.readable.getReader());
  let h;
  for (;;) {
    const head = await reader.head();
    if (head === null) throw new Error('Django closed the connection without an answer');
    h = parseHead(head);
    if (h.status >= 200) break;
  }
  takeCookies(h.headers);
  const get = (k) => h.headers.find(([n]) => n === k)?.[1];
  async function* bodyOf() {
    try {
      if (method === 'HEAD' || h.status === 204 || h.status === 304) return;
      if (/chunked/i.test(get('transfer-encoding') ?? '')) {
        for (;;) {
          const size = Number.parseInt((await reader.line()).split(';')[0], 16);
          if (!size) break;
          yield* reader.exactly(size);
          await reader.line();
        }
        return;
      }
      const len = get('content-length');
      if (len !== undefined) {
        if (Number(len) > 0) yield* reader.exactly(Number(len));
        return;
      }
      yield* reader.rest();
    } finally {
      void sock.close().catch(() => undefined);
    }
  }
  return { ...h, body: bodyOf() };
}

// ---------------------------------------------------------------- the machine

async function start(manifest, persona) {
  const support = await checkSupport();
  if (!support.ok) throw new Error(`This browser cannot run the demo’s machine: ${support.problems.join('; ')}`);
  const base = new URL('vm/', location.href);
  const at = (p) => new URL(p, base).href;
  const total = manifest.data.size + manifest.snapshot.size;
  let got = 0;
  const part = (size) => (f) => status('Downloading the demo', (got + f * size) / total);
  status('Downloading the demo', 0);
  const template = unzstd(await download(at(manifest.data.path), part(manifest.data.size)));
  got += manifest.data.size;
  const snapZ = await download(at(manifest.snapshot.path), part(manifest.snapshot.size));
  status('Preparing the machine’s disk');
  const disk = { name: DISK_STORE, version: 'v1' };
  await resetDataDisk(disk);
  await importDataDisk(template, disk);
  status('Starting the machine');
  const snap = decodeSnapshot(unzstd(snapZ));
  const rootUrl = at(manifest.root.path);
  // The same bytes the snapshot was taken on, reached over HTTP and from IndexedDB instead of as files: the
  // snapshot's records of its disks are this browser's (the manifest ties the files together).
  const distro = await openDistroDisk(rootUrl);
  const data = await openDataDisk({ ...disk, template, mode: 'persistent' });
  snap.disks = [distro.snapshotState(), data.snapshotState()];
  data.detach?.();
  const kernel = await createKernel({
    restore: snap,
    worker: true,
    transferRestore: true,
    distro: rootUrl,
    disks: [{ kind: 'data', ...disk, template, mode: 'persistent' }],
    log: (m) => log('[vm]', m),
  });
  log('machine resumed');
  jar.set('sessionid', persona.session);
  const port = manifest.port;

  const answer = async (req, reply) => {
    const post = (m, transfer = []) => reply.postMessage(m, transfer);
    post({ t: 'accept' });
    try {
      const r = await guestHttp(kernel, port, req.method, req.path, req.headers, req.body ? new Uint8Array(req.body) : null);
      post({ t: 'head', status: r.status, statusText: r.statusText, headers: r.headers.filter(([k]) => !DROP_RESPONSE.has(k)) });
      for await (const chunk of r.body) {
        const data = chunk.buffer.byteLength === chunk.byteLength ? chunk.buffer : chunk.slice().buffer;
        post({ t: 'chunk', data }, [data]);
      }
      post({ t: 'end' });
    } catch (e) {
      post({ t: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };
  navigator.serviceWorker.addEventListener('message', (ev) => {
    if (ev.data?.t === 'attendees-vm-fetch' && ev.ports[0]) void answer(ev.data, ev.ports[0]);
  });
  navigator.serviceWorker.startMessages();
  window.__attendeesDemo = { kernel, manifest, jar };
  return kernel;
}

// ---------------------------------------------------------------- the page

async function controlled() {
  if (!('serviceWorker' in navigator)) throw new Error('This demo needs a browser with service workers.');
  await navigator.serviceWorker.register('sw.js', { scope: './' });
  if (navigator.serviceWorker.controller) return;
  await new Promise((resolve) => {
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
    setTimeout(resolve, 3000);
  });
  if (!navigator.serviceWorker.controller) {
    // The first visit's page loaded before its service worker: once, load it again under it.
    if (!sessionStorage.getItem('attendees-demo-reloaded')) {
      sessionStorage.setItem('attendees-demo-reloaded', '1');
      location.reload();
      await new Promise(() => {});
    }
    throw new Error('The demo’s service worker did not take over this page (is site storage blocked?).');
  }
}

function show(manifest, persona) {
  const frame = $('app');
  frame.src = `${manifest.prefix}${persona.start}`;
  frame.addEventListener('load', () => document.body.classList.add('running'), { once: true });
  $('who').textContent = persona.label;
}

/** On GitHub Pages (owner.github.io/repo/), link to the repository the site was built from, fork or not. */
function sourceLink() {
  const owner = location.hostname.match(/^([^.]+)\.github\.io$/)?.[1];
  const repo = location.pathname.split('/').filter(Boolean)[0];
  if (owner && repo) $('source').href = `https://github.com/${owner}/${repo}`;
}

async function main() {
  sourceLink();
  try {
    status('Preparing');
    await controlled();
    const manifest = await (await fetch('vm/manifest.json', { cache: 'no-cache' })).json();
    const list = $('personas');
    const chosen = new URLSearchParams(location.search).get('as');
    const pick = (persona) =>
      new Promise((resolve) => {
        if (persona) return resolve(persona);
        document.body.classList.add('choosing');
        for (const p of manifest.personas) {
          const b = document.createElement('button');
          b.innerHTML = `<strong></strong><span></span>`;
          b.querySelector('strong').textContent = p.label;
          b.querySelector('span').textContent = p.blurb;
          b.onclick = () => resolve(p);
          list.append(b);
        }
      });
    // One machine per browser: its disk is in IndexedDB. The lock is held for as long as this tab lives.
    const owner = await new Promise((resolve) => {
      void navigator.locks.request(OWNER_LOCK, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise(() => {}) : undefined;
      });
    });
    if (!owner) throw new Error('The demo is already open in another tab of this browser: use that one, or close it and reload this one.');
    const persona = await pick(manifest.personas.find((p) => p.id === chosen));
    document.body.classList.remove('choosing');
    const url = new URL(location.href);
    url.searchParams.set('as', persona.id);
    history.replaceState(null, '', url);
    await start(manifest, persona);
    status('Opening attendees32');
    show(manifest, persona);
  } catch (e) {
    console.error(e);
    document.body.classList.add('failed');
    status(e instanceof Error ? e.message : String(e));
  }
}

void main();
