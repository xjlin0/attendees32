/**
 * Builds the in-browser demo (docs/demo.md): attendees32 itself, Django and Postgres, in a Linux machine (unkernel:
 * Linux compiled to WebAssembly) that the visitor's browser resumes from a snapshot taken here, so it never boots.
 *
 *   node demo/scripts/build-vm.mjs --db <db.dump> --out <site>
 *
 * Needs Node 24 (unkernel's floor), python3 with pip and git on the host (the guest's wheels are downloaded here),
 * and network access to Alpine's and Debian's mirrors, PyPI, GitHub releases (Python, the unkernel release).
 * Environment:
 *
 *   DEMO_URL_PREFIX    where the app's pages live on the site, e.g. /attendees32/app (required; Django bakes it in)
 *   REPO_VERSION       shown on the home page (e.g. main/abc1234)
 *   DEMO_VM_CACHE      downloads and the system image are kept here (default <repo>/.cache/demo-vm)
 *   DEMO_VM_EXTRA_CA   a CA for a TLS-inspecting proxy, added to the guest while it installs packages
 *
 * Three machines run here:
 * 1. The system image (cached under a hash of what goes into it): Alpine with Postgres 18 and PostGIS, Python 3.10
 *    (musl) and the app's requirements (guest/system.sh). About an hour: everything in the guest is emulated, and
 *    psycopg2 and opencc compile there.
 * 2. Its packer: Debian packs that root as a zstd erofs image labelled kwroot (guest/pack.sh; Alpine's mkfs.erofs
 *    has no zstd). Visitors read the image lazily by range requests.
 * 3. The snapshot: the image boots with a fresh data disk; the code goes to /app, the database cluster is made and
 *    the golden congregation restored from `--db` (made natively, see .github/workflows/pages.yml), the personas
 *    get their sessions, gunicorn starts and is warmed with warm.json, and the machine is saved and stopped.
 *
 * The data disk and the snapshot are compressed with zstd (a third to a half smaller than gzip); the page decodes
 * them with fzstd (no browser decodes zstd natively yet), so each is checked here by decoding it with fzstd.
 *
 * Output in <site>: index.html, host.js, sw.js, shim.js (demo/src), app/static/ (the app's static files, served
 * by the site itself), vm/ (manifest.json, the image, data disk and snapshot, unkernel's browser files).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync,
  rmSync, statSync, writeFileSync, writeSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { constants as Z, zstdCompressSync } from 'node:zlib';
import { decompress as fzstdDecompress } from 'fzstd';
import {
  bundledBoot, bundledKernelUrl, createImageFromKwsparse, createKernel, directBackend, encodeKwsparse,
  encodeSnapshot, fetchDistro, nodeFs, openDisk,
} from 'unkernel/node';

const [major] = process.versions.node.split('.').map(Number);
if (major < 24) {
  console.error(`build-vm: needs Node 24 or later (unkernel's floor); this is Node ${process.versions.node}`);
  process.exit(1);
}
const { values: args } = parseArgs({ options: { db: { type: 'string' }, out: { type: 'string' } } });
if (!args.db || !args.out) {
  console.error('usage: node demo/scripts/build-vm.mjs --db <db.dump> --out <site>');
  process.exit(1);
}
const PREFIX = (process.env.DEMO_URL_PREFIX ?? '').replace(/\/+$/, '');
if (!PREFIX.startsWith('/')) {
  console.error('build-vm: DEMO_URL_PREFIX must be the path of the app on the site, e.g. /attendees32/app');
  process.exit(1);
}

const here = dirname(new URL(import.meta.url).pathname);
const DEMO = resolve(here, '..');
const REPO = resolve(DEMO, '..');
const SITE = resolve(args.out);
const CACHE = resolve(process.env.DEMO_VM_CACHE ?? join(REPO, '.cache/demo-vm'));
process.env.UNKERNEL_CACHE_DIR ??= join(CACHE, 'unkernel');
mkdirSync(CACHE, { recursive: true });

/** The machine visitors run: memory, CPUs (an SMP snapshot needs a cross-origin isolated page), the guest port. */
const GUEST = { distro: 'attendees', memoryMiB: 768, cpus: 1, port: 8000 };
/**
 * Python for the guest: python-build-standalone's CPython 3.10 for aarch64 musl (the repo's Docker image is on
 * 3.10.12, for which there is no musl build; 3.10.20 is the line's last).
 */
const PYTHON = {
  url: 'https://github.com/astral-sh/python-build-standalone/releases/download/20260718/cpython-3.10.20%2B20260718-aarch64-unknown-linux-musl-install_only_stripped.tar.gz',
  sha256: '95c4a998d2efef51c45f3d18134b082b7b5144486472273ccab52fb4ce54892e',
};
/**
 * zstd for the data disk and the snapshot: the strongest level, with long-distance matching over a 64 MiB window.
 * fzstd 0.1.1 decodes a 128 MiB window (level 22's default) to wrong bytes without an error: hence the window,
 * and the check in compress().
 */
const ZSTD = { [Z.ZSTD_c_compressionLevel]: 22, [Z.ZSTD_c_windowLog]: 26, [Z.ZSTD_c_enableLongDistanceMatching]: 1, [Z.ZSTD_c_checksumFlag]: 1 };
/** Requirements without wheels for linux aarch64 / CPython 3.10: built in the guest (two compile, two are pure Python). */
const SOURCE_ONLY = ['django-celery-beat', 'psycopg2', 'opencc', 'django-json-widget'];

const work = mkdtempSync(join(tmpdir(), 'attendees-vm-'));
const t0 = Date.now();
const log = (msg) => console.log(`[vm ${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${msg}`);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Run a shell script (POSIX sh: Alpine has no bash until it installs it) in the guest as root; throws with the end of its output on a non-zero exit. */
async function sh(vm, script, what, env = {}) {
  const s = Date.now();
  const prelude = Object.entries(env).map(([k, v]) => `export ${k}=${JSON.stringify(String(v))}`).join('\n');
  const r = await vm.exec('sh', ['-c', `${prelude}\n${script}`], { user: 'root' });
  const out = `${r.stdout}${r.stderr}`.trim();
  if (r.exitCode !== 0) throw new Error(`guest: ${what} failed (exit ${r.exitCode}):\n${out.slice(-6000)}`);
  log(`${what}: ${((Date.now() - s) / 1000).toFixed(0)} s${out ? `\n${out.replace(/^/gm, '    ')}` : ''}`);
  return r.stdout;
}

async function newDataDisk(path, module) {
  rmSync(path, { force: true });
  rmSync(`${path}.kwsnap`, { force: true });
  await createImageFromKwsparse(path, bundledBoot(module).datadisk);
}

// ---------------------------------------------------------------- machine 1: the system image

/** requirements/base.txt as the guest installs it: the git requirement as the sdist built here, gunicorn added. */
function guestRequirements(wheels) {
  const lines = readFileSync(join(REPO, 'requirements/base.txt'), 'utf8').split('\n');
  const address = readdirSync(wheels).find((f) => f.startsWith('django-address-') || f.startsWith('django_address-'));
  if (!address) throw new Error('the django-address sdist was not built');
  const production = readFileSync(join(REPO, 'requirements/production.txt'), 'utf8').match(/^gunicorn==\S+/m)?.[0];
  return [
    ...lines.map((l) => (l.startsWith('-e git+') ? `/mnt/stage/wheels/${address}` : l)),
    production ?? 'gunicorn==22.0.0',
    '',
  ].join('\n');
}

/** The guest's Python packages, downloaded here: musllinux wheels for aarch64 / CPython 3.10 and the source-only ones. */
function stageWheels(dir) {
  mkdirSync(dir, { recursive: true });
  const reqs = readFileSync(join(REPO, 'requirements/base.txt'), 'utf8')
    .split('\n')
    .map((l) => l.replace(/\s+#.*$/, '').trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('-'));
  const binary = reqs.filter((l) => !SOURCE_ONLY.some((p) => l.toLowerCase().startsWith(`${p}==`)));
  const source = reqs.filter((l) => !binary.includes(l));
  const file = join(work, 'binary.txt');
  writeFileSync(file, `${binary.join('\n')}\n`);
  const platform = ['musllinux_1_2_aarch64', 'musllinux_1_1_aarch64', 'linux_aarch64'].flatMap((p) => ['--platform', p]);
  const pip = (extra) => execFileSync('python3', ['-m', 'pip', 'download', '-q', '--disable-pip-version-check', '-d', dir, ...extra], { stdio: ['ignore', 'inherit', 'inherit'] });
  pip([...platform, '--python-version', '3.10', '--implementation', 'cp', '--abi', 'cp310', '--abi', 'abi3', '--abi', 'none', '--only-binary=:all:', '-r', file]);
  const gitReq = readFileSync(join(REPO, 'requirements/base.txt'), 'utf8').match(/^-e (git\+\S+)/m)?.[1];
  pip(['--no-deps', '--no-binary=:all:', ...source, ...(gitReq ? [gitReq] : [])]);
}

async function stagePython(dest) {
  const cached = join(CACHE, `python-${PYTHON.sha256.slice(0, 16)}.tar.gz`);
  if (!existsSync(cached)) {
    const r = await fetch(PYTHON.url);
    if (!r.ok) throw new Error(`${PYTHON.url}: HTTP ${r.status}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    if (sha(bytes) !== PYTHON.sha256) throw new Error('the Python download does not match its pinned hash');
    writeFileSync(cached, bytes);
  }
  copyFileSync(cached, dest);
}

/** The distro header unkernel reads from an image's first bytes (erofs leaves them unused): name, no prefetch hint. */
function writeDistroHeader(path, id) {
  const h = Buffer.alloc(128);
  h.write('KWDISTRO', 0, 'latin1');
  h.writeUInt32LE(1, 8);
  h.writeUInt32LE(128, 12);
  h.writeBigUInt64LE(BigInt(statSync(path).size), 16);
  h.writeBigUInt64LE(0n, 24);
  h.write(GUEST.distro, 32, 'latin1');
  h.write(id, 64, 'latin1');
  const fd = openSync(path, 'r+');
  writeSync(fd, h, 0, h.length, 0);
  closeSync(fd);
}

async function systemImage(module) {
  const inputs = [
    readFileSync(join(here, 'guest/system.sh')),
    readFileSync(join(here, 'guest/pack.sh')),
    readFileSync(join(REPO, 'requirements/base.txt')),
    readFileSync(join(REPO, 'requirements/production.txt')),
    Buffer.from(JSON.stringify({ PYTHON, SOURCE_ONLY, GUEST })),
    Buffer.from(readFileSync(new URL('../package-lock.json', import.meta.url))),
  ];
  const key = sha(Buffer.concat(inputs)).slice(0, 16);
  const image = join(CACHE, `root-${key}.erofs`);
  if (existsSync(image)) {
    log(`system image: the cached ${key}`);
    return image;
  }
  const stage = join(work, 'stage');
  mkdirSync(stage, { recursive: true });
  log('system image: downloading the guest\'s Python and its packages');
  await stagePython(join(stage, 'python.tar.gz'));
  stageWheels(join(stage, 'wheels'));
  writeFileSync(join(stage, 'requirements.txt'), guestRequirements(join(stage, 'wheels')));
  if (process.env.DEMO_VM_EXTRA_CA) copyFileSync(process.env.DEMO_VM_EXTRA_CA, join(stage, 'extra-ca.crt'));
  const out = join(work, 'image');
  mkdirSync(out);
  // The build machine's disk is kept until the image is packed: a build that fails late resumes where it was
  // (system.sh skips the steps it finished), instead of installing and compiling everything again.
  const data = join(CACHE, `system-${key}.img`);
  if (existsSync(data)) log('system image: resuming on the disk of an unfinished build');
  else await newDataDisk(data, module);
  log('system image: booting Alpine');
  const vm = await createKernel({
    distro: await fetchDistro('alpine'), disks: [await openDisk(data)], net: directBackend(), memoryMiB: 2048, log: () => {},
  });
  try {
    await vm.mount('/mnt/stage', nodeFs(stage), { readOnly: true });
    await vm.mount('/mnt/out', nodeFs(out));
    await sh(vm, readFileSync(join(here, 'guest/system.sh'), 'utf8'), 'system image');
    await vm.exec('sh', ['-c', 'sync'], { user: 'root' });
  } finally {
    await vm.stop();
  }
  // The packer: root.tar (with the proxy's CA, if any) in, root.erofs out, on a scratch disk.
  if (process.env.DEMO_VM_EXTRA_CA) copyFileSync(process.env.DEMO_VM_EXTRA_CA, join(out, 'extra-ca.crt'));
  const packOut = join(work, 'packed');
  mkdirSync(packOut);
  const scratch = join(work, 'pack.img');
  await newDataDisk(scratch, module);
  log('system image: booting Debian to pack it');
  const packer = await createKernel({
    distro: await fetchDistro('debian'), disks: [await openDisk(scratch)], net: directBackend(), memoryMiB: 2048, log: () => {},
  });
  try {
    await packer.mount('/mnt/stage', nodeFs(out), { readOnly: true });
    await packer.mount('/mnt/out', nodeFs(packOut));
    await sh(packer, readFileSync(join(here, 'guest/pack.sh'), 'utf8'), 'pack');
    await packer.exec('sh', ['-c', 'sync'], { user: 'root' });
  } finally {
    await packer.stop();
  }
  rmSync(scratch, { force: true });
  const packed = join(packOut, 'root.erofs');
  writeDistroHeader(packed, `attendees-${key}`);
  copyFileSync(packed, `${image}.tmp`);
  execFileSync('mv', [`${image}.tmp`, image]);
  rmSync(data, { force: true });
  log(`system image: ${(statSync(image).size / 1048576).toFixed(0)} MiB (${key})`);
  return image;
}

// ---------------------------------------------------------------- machine 2: the app and its snapshot

/** The code as the guest gets it: the repository without what only development or the build needs. */
function stageApp(dest) {
  const skip = new Set(['.git', 'node_modules', 'staticfiles', 'site', '.cache', 'demo', 'test-results', 'playwright-report', '.envs']);
  cpSync(REPO, dest, { recursive: true, filter: (src) => !skip.has(src.slice(REPO.length + 1).split('/')[0]) });
}

/** The demo's own request into the guest: vm.fetch with a persona's session. */
async function guestGet(vm, path, session, headers = {}) {
  const r = await vm.fetch(`http://localhost:${GUEST.port}${path}`, {
    redirect: 'manual',
    headers: { ...headers, ...(session ? { cookie: `sessionid=${session}` } : {}) },
  });
  await r.arrayBuffer();
  return r.status;
}

async function snapshot(module, image) {
  const app = join(work, 'app');
  stageApp(app);
  const dbDir = join(work, 'db');
  mkdirSync(dbDir);
  copyFileSync(resolve(args.db), join(dbDir, 'db.dump'));
  const out = join(work, 'snapshot-out');
  mkdirSync(out);
  const data = join(work, 'data.img');
  await newDataDisk(data, module);
  log('snapshot: booting the system image');
  const vm = await createKernel({
    distro: image, disks: [await openDisk(data)], memoryMiB: GUEST.memoryMiB, cpus: GUEST.cpus, log: () => {},
  });
  try {
    const mounts = [
      await vm.mount('/mnt/app', nodeFs(app), { readOnly: true }),
      await vm.mount('/mnt/db', nodeFs(dbDir), { readOnly: true }),
      await vm.mount('/mnt/out', nodeFs(out)),
    ];
    await sh(vm, readFileSync(join(here, 'guest/app.sh'), 'utf8'), 'app', {
      DEMO_URL_PREFIX: PREFIX, REPO_VERSION: process.env.REPO_VERSION ?? 'demo',
    });
    for (const m of mounts) await m.unmount(); // a visitor's machine is not given these
    await sh(vm, `cd /app && set -a && . ./demo.env && set +a && nohup /opt/venv/bin/gunicorn config.wsgi --bind 127.0.0.1:${GUEST.port} --workers 1 --threads 4 --timeout 600 >>/var/log/gunicorn.log 2>&1 </dev/null & echo started`, 'gunicorn');
    const until = Date.now() + 15 * 60_000;
    while ((await guestGet(vm, '/accounts/login/').catch(() => 0)) !== 200) {
      if (Date.now() > until) throw new Error('gunicorn did not answer in the guest');
      await new Promise((r) => setTimeout(r, 1000));
    }
    const sessions = JSON.parse(readFileSync(join(out, 'sessions.json'), 'utf8'));
    const warm = JSON.parse(readFileSync(join(here, 'warm.json'), 'utf8')).requests;
    for (let pass = 1; pass <= 2; pass++) {
      const s = Date.now();
      let failed = 0;
      for (const r of warm) {
        const status = await guestGet(vm, r.path, sessions[r.who], r.headers).catch(() => 0);
        if (status >= 500 || status === 0) failed++;
      }
      log(`snapshot: warm pass ${pass}: ${warm.length} requests in ${((Date.now() - s) / 1000).toFixed(0)} s${failed ? `, ${failed} failed` : ''}`);
      if (failed) throw new Error(`${failed} warm-up requests failed in the guest`);
    }
    await sh(vm, ': > /var/log/gunicorn.log; sync', 'settle');
    await new Promise((r) => setTimeout(r, 3000));
    const snap = await vm.snapshot({ stop: true });
    log(`snapshot: ${(snap.memory.byteLength / 1048576).toFixed(0)} MiB machine, ${((snap.freeBytes ?? 0) / 1048576).toFixed(0)} MiB free`);
    return { snapshot: encodeSnapshot(snap), data, sessions, static: join(out, 'static') };
  } catch (e) {
    const r = await Promise.race([
      vm.exec('sh', ['-c', 'tail -n 60 /var/log/gunicorn.log; dmesg | tail -n 20; ps'], { user: 'root' }),
      new Promise((res) => setTimeout(() => res(null), 20_000)),
    ]).catch(() => null);
    if (r) console.error(`guest diagnostics:\n${r.stdout}${r.stderr}`);
    await vm.stop();
    throw e;
  }
}

/** zstd (ZSTD), checked: what the page's fzstd makes of it must be the input. */
function compress(bytes, what) {
  const s = Date.now();
  const z = zstdCompressSync(bytes, { params: ZSTD });
  if (Buffer.compare(Buffer.from(fzstdDecompress(z)), Buffer.from(bytes)) !== 0) throw new Error(`fzstd does not decode the ${what} back`);
  log(`${what}: ${(bytes.byteLength / 1048576).toFixed(0)} MiB to ${(z.byteLength / 1048576).toFixed(1)} MiB (zstd, ${((Date.now() - s) / 1000).toFixed(0)} s)`);
  return z;
}

/** The data disk's non-zero 4 KiB blocks as a kwsparse image (what the page gives the machine as its data disk). */
function kwsparseOf(path) {
  const size = statSync(path).size;
  const fd = openSync(path, 'r');
  const blocks = [];
  const buf = Buffer.alloc(1 << 20);
  for (let off = 0; off < size; off += buf.length) {
    const n = readSync(fd, buf, 0, Math.min(buf.length, size - off), off);
    for (let b = 0; b < n; b += 4096) {
      const block = buf.subarray(b, b + 4096);
      if (block.some((x) => x !== 0)) blocks.push([(off + b) / 4096, Uint8Array.from(block)]);
    }
  }
  closeSync(fd);
  return encodeKwsparse({ size, blockSize: 4096, blocks });
}

// ---------------------------------------------------------------- the site

async function main() {
  const module = await WebAssembly.compile(readFileSync(bundledKernelUrl));
  const image = await systemImage(module);
  const made = await snapshot(module, image);

  rmSync(SITE, { recursive: true, force: true });
  const vmDir = join(SITE, 'vm');
  mkdirSync(vmDir, { recursive: true });
  const put = (base, ext, bytes) => {
    const name = `${base}.${sha(bytes).slice(0, 16)}.${ext}`;
    writeFileSync(join(vmDir, name), bytes);
    return { path: name, size: bytes.byteLength };
  };
  const root = put('root', 'erofs', readFileSync(image));
  const dataRaw = kwsparseOf(made.data);
  const data = put('data', 'kwsparse.zst', compress(dataRaw, 'data disk'));
  const snap = put('machine', 'kwsnap.zst', compress(made.snapshot, 'snapshot'));

  // unkernel's browser files and the kernel, as the package ships them (its entries load their chunks and the
  // kernel relative to themselves). Node-only files and the GPU renderers stay out.
  const require = createRequire(join(DEMO, 'package.json'));
  const pkg = dirname(require.resolve('unkernel/package.json'));
  const skip = new Set(['cli.mjs', 'node.mjs', 'cli-imports.mjs', 'virgl.wasm', 'virgl.mjs', 'kwvk-naga.wasm']);
  cpSync(join(pkg, 'dist'), join(vmDir, 'unkernel'), {
    recursive: true,
    filter: (src) => { const base = src.split('/').pop(); return !base.endsWith('.d.mts') && !skip.has(base); },
  });
  for (const f of ['LICENSE', 'LICENSE-MIT', 'THIRD-PARTY.md']) copyFileSync(join(pkg, f), join(vmDir, 'unkernel', f));
  // fzstd, the page's zstd decoder (one ES module), with its licence.
  const fzstd = dirname(dirname(require.resolve('fzstd')));  // lib/index.js (its exports hide package.json)
  mkdirSync(join(vmDir, 'fzstd'));
  copyFileSync(join(fzstd, 'esm/index.mjs'), join(vmDir, 'fzstd/index.mjs'));
  copyFileSync(join(fzstd, 'LICENSE'), join(vmDir, 'fzstd/LICENSE'));
  const kernel = statSync(join(vmDir, 'unkernel/unkernel.wasm')).size;
  const unkernelVersion = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;

  const manifest = {
    version: 1,
    id: sha(Buffer.from([root.path, data.path, snap.path, unkernelVersion].join('\n'))).slice(0, 16),
    built: new Date().toISOString(),
    unkernel: unkernelVersion,
    prefix: PREFIX,
    memoryMiB: GUEST.memoryMiB,
    cpus: GUEST.cpus,
    port: GUEST.port,
    kernel: { path: 'unkernel/unkernel.wasm', size: kernel },
    root,
    compression: 'zstd',
    data: { ...data, rawSize: dataRaw.byteLength },
    snapshot: { ...snap, rawSize: made.snapshot.byteLength },
    // The personas' sessions in the snapshot's database: the page hands the chosen one to Django as its cookie.
    personas: [
      { id: 'golden_data_organizer', label: 'A data organizer', blurb: 'Runs the congregation’s records: the roster, families, reports.', start: '/persons/attendees/', session: made.sessions.golden_data_organizer },
      { id: 'golden_member', label: 'A parent', blurb: '陳志明, who looks after his own family’s records and his children’s activities.', start: '/persons/attendee/self', session: made.sessions.golden_member },
    ],
  };
  writeFileSync(join(vmDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const f of ['index.html', 'host.js', 'sw.js', 'shim.js']) copyFileSync(join(DEMO, 'src', f), join(SITE, f));
  const appRel = PREFIX.split('/').filter(Boolean).slice(-1)[0];
  cpSync(made.static, join(SITE, appRel, 'static'), { recursive: true });
  writeFileSync(join(SITE, '.nojekyll'), '');
  const mib = (n) => `${(n / 1048576).toFixed(1)} MiB`;
  log(`wrote ${SITE}: build ${manifest.id}; system image ${mib(root.size)}, data disk ${mib(data.size)}, snapshot ${mib(snap.size)} (zstd), kernel ${mib(kernel)}`);
}

try {
  await main();
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(0);
