/**
 * The demo's service worker (docs/demo.md): every request of the app's pages goes to the machine that runs
 * attendees32 in the demo's tab (host.js), which asks Django in the machine and streams the answer back here.
 *
 * - `<prefix>/static/…` is served by the site itself (the build copies the app's static files there).
 * - `<prefix>/…` is the app's: relayed to the machine with the prefix taken off (Django adds it to what it writes).
 * - The demo's own files (index.html, host.js, vm/…) and other sites' (the CDN's scripts) go to the network.
 * - A root-absolute path asked for by an app page (`/persons/api/…`: the app writes many without the prefix) is
 *   the app's too.
 * - The app's HTML gets shim.js, which keeps its navigations below the prefix.
 */
const SCOPE = new URL(self.registration.scope).pathname; // e.g. /attendees32/
const ACCEPT_MS = 10_000;
let prefix;

async function appPrefix() {
  if (!prefix) {
    const r = await fetch(`${SCOPE}vm/manifest.json`, { cache: 'no-cache' });
    prefix = (await r.json()).prefix;
  }
  return prefix;
}

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(route(e, url));
});

const below = (path, p) => path === p || path.startsWith(`${p}/`);

async function route(e, url) {
  const app = await appPrefix();
  const path = url.pathname;
  if (below(path, app)) {
    const rest = path.slice(app.length) || '/';
    if (rest.startsWith('/static/')) return fetch(e.request);
    return relay(e.request, rest + url.search, app);
  }
  if (path.startsWith(SCOPE) || path === SCOPE.slice(0, -1)) return fetch(e.request);
  const client = e.clientId ? await self.clients.get(e.clientId) : null;
  if (client && below(new URL(client.url).pathname, app)) {
    if (path.startsWith('/static/')) return fetch(`${app}${path}${url.search}`);
    return relay(e.request, path + url.search, app);
  }
  return fetch(e.request);
}

const page = (status, title, text) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;margin:3rem;max-width:40rem"><h1>${title}</h1><p>${text}</p><p><a href="${SCOPE}" target="_top">Open the demo</a></p>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8' } },
  );

/** One request to the machine in the demo's tab: every window gets it on a port of its own; the host accepts it. */
async function relay(request, path, app) {
  const body = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  const headers = [];
  request.headers.forEach((v, k) => headers.push([k, v]));
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const answer = await new Promise((resolve) => {
    let chosen;
    const ports = [];
    const timer = setTimeout(() => {
      for (const p of ports) p.close();
      resolve(null);
    }, ACCEPT_MS);
    for (const w of windows) {
      const { port1, port2 } = new MessageChannel();
      ports.push(port1);
      let controller;
      port1.onmessage = (ev) => {
        const m = ev.data;
        if (m.t === 'accept') {
          if (chosen) return port1.close();
          chosen = port1;
          clearTimeout(timer);
          for (const p of ports) if (p !== port1) p.close();
        } else if (port1 !== chosen) {
          /* another window */
        } else if (m.t === 'head') {
          const stream = request.method === 'HEAD' || [204, 205, 304].includes(m.status) || (m.status >= 300 && m.status < 400)
            ? null
            : new ReadableStream({ start: (c) => { controller = c; }, cancel: () => port1.close() });
          resolve({ ...m, stream });
        } else if (m.t === 'chunk') controller?.enqueue(new Uint8Array(m.data));
        else if (m.t === 'end') {
          controller?.close();
          port1.close();
        } else if (m.t === 'error') {
          resolve({ error: m.message });
          controller?.error(new Error(m.message));
          port1.close();
        }
      };
      w.postMessage({ t: 'attendees-vm-fetch', method: request.method, path, headers, body }, [port2]);
    }
    if (!windows.length) {
      clearTimeout(timer);
      resolve(null);
    }
  });
  if (!answer)
    return page(503, 'The demo is not running', 'attendees32 runs in the demo’s own tab of this browser. Open the demo to start it.');
  if (answer.error) return page(502, 'The demo’s machine did not answer', answer.error);

  const location = answer.headers.find(([k]) => k === 'location')?.[1];
  if (location && answer.status >= 300 && answer.status < 400) return Response.redirect(new URL(location, self.location.origin).href, answer.status === 301 ? 301 : answer.status === 308 ? 308 : answer.status === 307 ? 307 : 302);
  const out = new Headers(answer.headers);
  const html = (out.get('content-type') ?? '').startsWith('text/html');
  if (!html || !answer.stream) return new Response(answer.stream, { status: answer.status, statusText: answer.statusText, headers: out });
  // The app's pages: the shim first, so it sees every navigation the page makes.
  const text = await new Response(answer.stream).text();
  const shim = `<script src="${SCOPE}shim.js" data-app="${app}" data-scope="${SCOPE}"></script>`;
  const at = text.search(/<head[^>]*>/i);
  const withShim = at < 0 ? shim + text : text.replace(/<head[^>]*>/i, (h) => h + shim);
  out.delete('content-length');
  return new Response(withShim, { status: answer.status, statusText: answer.statusText, headers: out });
}
