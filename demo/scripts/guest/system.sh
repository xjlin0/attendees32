# The demo machine's system (demo/scripts/build-vm.mjs, machine 1): Alpine with Postgres and PostGIS, Python 3.10
# (python-build-standalone's musl build) and the app's requirements in /opt/venv. The build tools go again
# afterwards, then the root (Alpine's image plus these changes) is written to /mnt/out/root.tar for the packer
# (pack.sh: Alpine's mkfs.erofs has no zstd). No database cluster: app.sh makes it, on the data disk.
# Mounts: /mnt/stage (python.tar.gz, requirements.txt, wheels/, extra-ca.crt), /mnt/out.
set -eu
t() { echo "== $(date +%T) $*"; }
# Each step marks itself done, so a build that failed later resumes after it (build-vm.mjs keeps the disk).
DONE=/data/demo-build; mkdir -p $DONE  # on the data disk, outside the root: not packed
done_() { touch "$DONE/$1"; }
todo() { [ ! -e "$DONE/$1" ]; }
if [ -f /mnt/stage/extra-ca.crt ] && [ ! -f /root/ca.orig ]; then  # a TLS-inspecting proxy; removed before packing
  cp /etc/ssl/certs/ca-certificates.crt /root/ca.orig
  cat /mnt/stage/extra-ca.crt >> /etc/ssl/certs/ca-certificates.crt
fi
export PIP_CERT=/etc/ssl/certs/ca-certificates.crt

# Postgres 18: the version Alpine builds its PostGIS for. The build's dump comes from Postgres 17 and restores.
RUNTIME="postgresql18 postgresql18-contrib postgis bash tzdata"
# psycopg2 and opencc build from source. The musl Python was built with clang and hands its flags
# (--rtlib=compiler-rt) to C extensions, so C goes through clang; opencc's C++ through GCC (clang rejects its
# vendored rapidjson outright).
BUILD="gcc g++ make musl-dev linux-headers postgresql18-dev clang compiler-rt"
if todo apk; then
  t apk
  # Plain HTTP: the mirrors over HTTPS failed intermittently in the machine. apk checks every package's signature.
  sed -i 's#https://#http://#' /etc/apk/repositories
  grep -q community /etc/apk/repositories || sed -n 1p /etc/apk/repositories | sed 's#/main$#/community#' >> /etc/apk/repositories
  for i in 1 2 3 4 5; do apk update -q && break; sleep 5; done
  apk add -q $RUNTIME $BUILD
  done_ apk
fi

if todo python; then
  t python
  rm -rf /opt/python /opt/venv && mkdir -p /opt/python
  tar xzf /mnt/stage/python.tar.gz -C /opt/python --strip-components=1
  /opt/python/bin/python3.10 -m venv /opt/venv
  done_ python
fi

if todo pip; then
  t "pip (psycopg2 and opencc compile here)"
  # GCC 15 rejects opencc's rapidjson (a const member assigned in a template body: -fpermissive and
  # -Wno-template-body let it through), and its libstdc++ no longer brings in <cstdint>, which opencc relies on.
  export CC=clang CXX=g++ CXXFLAGS="-fpermissive -Wno-template-body -include cstdint"
  /opt/venv/bin/pip install -q --disable-pip-version-check --no-cache-dir --find-links /mnt/stage/wheels \
    -r /mnt/stage/requirements.txt >/tmp/pip.log 2>&1 || { grep -m8 "error:" /tmp/pip.log | cut -c1-200; tail -30 /tmp/pip.log; exit 1; }
  done_ pip
fi
# musllinux wheels for CPython 3.10 name their extensions *-linux-gnu.so (CPython before 3.13 said gnu on musl
# too), while this Python only loads its own suffix: give them that name.
SUFFIX=$(/opt/venv/bin/python -c "import sysconfig; print(sysconfig.get_config_var('EXT_SUFFIX'))")
if [ "$SUFFIX" != ".cpython-310-aarch64-linux-gnu.so" ]; then
  n=0
  for f in $(find /opt/venv/lib/python3.10/site-packages -name '*.cpython-310-aarch64-linux-gnu.so'); do
    to="${f%.cpython-310-aarch64-linux-gnu.so}$SUFFIX"
    [ -e "$to" ] || { mv "$f" "$to"; n=$((n + 1)); }
  done
  echo "extensions renamed to $SUFFIX: $n"
fi
/opt/venv/bin/python -c "import _cffi_backend, PIL.Image, opencc, psycopg2, django, cryptography.hazmat.bindings._rust; opencc.OpenCC('s2t.json'); print('python ok, django', django.get_version())"

t clean
apk del -q $BUILD >/dev/null 2>&1 || true
# What the demo never runs: pip, the standard library's tests and tools, the packages' test suites.
rm -rf /opt/venv/lib/python3.10/site-packages/pip /opt/venv/lib/python3.10/site-packages/pip-* /opt/venv/bin/pip*
P=/opt/python/lib/python3.10
rm -rf $P/test $P/idlelib $P/tkinter $P/turtledemo $P/ensurepip $P/lib2to3 $P/pydoc_data $P/config-3.10-*/libpython3.10.a
find /opt/venv/lib/python3.10/site-packages -type d -name tests -prune -exec rm -rf {} +
/opt/venv/bin/python -c "import django, psycopg2, opencc, rest_framework, allauth, pghistory; print('imports ok after trims')"
rm -rf /var/cache/apk/* /root/.cache /tmp/* /usr/share/doc/* /usr/share/man/*
if [ -f /root/ca.orig ]; then mv /root/ca.orig /etc/ssl/certs/ca-certificates.crt; fi
printf '%s\n' attendees > /usr/lib/kw-distro
echo "$(postgres --version)"

t tar
# The root as Alpine's image plus this machine's changes, without unkernel's own layer (/kw/layer: the base puts
# it on top of every distro at boot). The upper directory becomes a lower one, so its whiteouts hold.
mkdir -p /mnt/merged
mount -t overlay overlay -o ro,lowerdir=$(ls -d /data/distros/*/upper | head -1):/run/kw-lower/kw/distro /mnt/merged
du -sm /mnt/merged | cut -f1 | sed 's/$/ MiB root/'
rm -f /mnt/out/root.tar
tar -C /mnt/merged --numeric-owner -cpf /mnt/out/root.tar .  # busybox tar: no xattrs (the root needs none)
umount /mnt/merged
t done
