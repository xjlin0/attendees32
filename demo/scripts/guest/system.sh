# The demo machine's system (demo/scripts/build-vm.mjs, machine 1): Debian with Postgres and PostGIS, Python 3.10
# and the app's requirements in /opt/venv, an empty database. The build tools go again afterwards, then the root
# (Debian's image plus these changes) is packed into a zstd erofs image at /mnt/out/root.erofs.
# Mounts: /mnt/stage (python.tar.gz, requirements.txt, wheels/, extra-ca.crt), /mnt/out.
set -euo pipefail
t() { echo "== $(date +%T) $*"; }
# Each step marks itself done, so a build that failed later resumes after it (build-vm.mjs keeps the disk).
DONE=/data/demo-build; mkdir -p $DONE  # on the data disk, outside the root: not packed
done_() { touch "$DONE/$1"; }
todo() { [ ! -e "$DONE/$1" ]; }
export DEBIAN_FRONTEND=noninteractive
if [ -f /mnt/stage/extra-ca.crt ] && [ ! -f /root/ca.orig ]; then  # a TLS-inspecting proxy; removed before packing
  cp /etc/ssl/certs/ca-certificates.crt /root/ca.orig
  cat /mnt/stage/extra-ca.crt >> /etc/ssl/certs/ca-certificates.crt
fi
export PIP_CERT=/etc/ssl/certs/ca-certificates.crt

RUNTIME="postgresql-17 postgresql-17-postgis-3 libpq5 procps ca-certificates gettext erofs-utils"
BUILD="gcc-12 g++-12 make libpq-dev"  # psycopg2 and opencc (whose rapidjson GCC 14 rejects) build from source
if todo apt; then
  t apt
  apt-get update -q >/dev/null
  apt-get install -y -q --no-install-recommends $RUNTIME $BUILD >/tmp/apt.log 2>&1 || { tail -40 /tmp/apt.log; exit 1; }
  done_ apt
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
  export CC=gcc-12 CXX=g++-12
  /opt/venv/bin/pip install -q --disable-pip-version-check --no-cache-dir --find-links /mnt/stage/wheels \
    -r /mnt/stage/requirements.txt >/tmp/pip.log 2>&1 || { grep -n " error" /tmp/pip.log | head; tail -40 /tmp/pip.log; exit 1; }
  done_ pip
fi
/opt/venv/bin/python -c "import opencc, psycopg2, django; opencc.OpenCC('s2t.json'); print('python ok, django', django.get_version())"

if todo postgres; then
  t postgres
  # Debian made the cluster at install (and started it); settings for a small single-user machine. No JIT: its
  # LLVM is not needed.
  cat > /etc/postgresql/17/main/conf.d/demo.conf <<'CONF'
jit = off
shared_buffers = 32MB
max_connections = 20
CONF
  pg_ctlcluster 17 main restart
  su postgres -c "psql -q -c \"CREATE ROLE attendees LOGIN SUPERUSER PASSWORD 'attendees'\""
  su postgres -c "createdb -O attendees attendees"
  pg_ctlcluster 17 main stop
  done_ postgres
fi

t clean
apt-get purge -y -q $BUILD >/dev/null 2>&1
apt-get autoremove -y -q --purge >/dev/null 2>&1
apt-get clean
rm -rf /var/lib/apt/lists/* /root/.cache /usr/share/doc/* /usr/share/man/* /tmp/*
if [ -f /root/ca.orig ]; then mv /root/ca.orig /etc/ssl/certs/ca-certificates.crt; fi
printf '%s\n' attendees > /usr/lib/kw-distro

t pack
# The root as Debian's image plus this machine's changes, without unkernel's own layer (/kw/layer: the base puts
# it on top of every distro at boot). The upper directory becomes a lower one, so its whiteouts hold. zstd is
# the compression this kernel reads (lzma and deflate it refuses).
mkdir -p /mnt/merged
mount -t overlay overlay -o ro,lowerdir=/data/distros/debian/upper:/run/kw-lower/kw/distro /mnt/merged
du -sh /mnt/merged | cut -f1 | sed 's/^/merged root: /'
rm -f /mnt/out/root.erofs
mkfs.erofs -zzstd -C65536 -L kwroot /mnt/out/root.erofs /mnt/merged >/dev/null
umount /mnt/merged
du -h /mnt/out/root.erofs | cut -f1 | sed 's/^/image: /'
t done
