# The app in the demo machine (demo/scripts/build-vm.mjs, machine 2), on the system image: the code in /app, its
# static files (to /mnt/out/static for the site, which serves them), the database cluster (on the data disk), the
# golden congregation restored from the build's dump, statistics, and the personas' sessions
# (/mnt/out/sessions.json). Mounts: /mnt/app (the code), /mnt/db (db.dump), /mnt/out. Environment:
# DEMO_URL_PREFIX, REPO_VERSION.
set -eu
t() { echo "== $(date +%T) $*"; }
PGD=/var/lib/postgresql/data
pg() { su postgres -c "$*"; }

t code
rm -rf /app && mkdir /app
(cd /mnt/app && tar cf - .) | (cd /app && tar xf - --no-same-owner)
cat > /app/demo.env <<ENV
DJANGO_SETTINGS_MODULE=config.settings.demo
DATABASE_URL=postgres://attendees:attendees@127.0.0.1:5432/attendees
REDIS_URL=redis://127.0.0.1:6379/0
CELERY_BROKER_URL=memory://
USE_DOCKER=no
DEMO_URL_PREFIX=${DEMO_URL_PREFIX}
REPO_VERSION=${REPO_VERSION}
DJANGO_LOGIN_FAILED_RATE_LIMIT=1000/m
ENV
cd /app && set -a && . ./demo.env && set +a

t static files
/opt/venv/bin/python manage.py collectstatic --noinput >/dev/null
rm -rf /mnt/out/static && mkdir -p /mnt/out/static
(cd /app/staticfiles && tar cf - .) | (cd /mnt/out/static && tar xf - --no-same-owner)
# The site serves them; Django only needs the manifest to name them (COMPRESS_ENABLED is off in the demo).
find /app/staticfiles -type f ! -name staticfiles.json -delete

t database
mkdir -p /run/postgresql "$PGD" && chown postgres:postgres /run/postgresql /var/lib/postgresql "$PGD"
if [ ! -s "$PGD/PG_VERSION" ]; then
  pg "initdb -D $PGD -E UTF8 --locale=C.UTF-8 --auth=trust" >/dev/null
  # A small single-user machine. No JIT: its LLVM is not needed.
  printf "jit = off\nshared_buffers = 32MB\nmax_connections = 20\nlisten_addresses = '127.0.0.1'\n" >> "$PGD/postgresql.conf"
fi
pg "pg_ctl -D $PGD status" >/dev/null 2>&1 || pg "pg_ctl -D $PGD -l /var/lib/postgresql/log -w start" >/dev/null
pg "psql -q -tc \"SELECT 1 FROM pg_roles WHERE rolname = 'attendees'\"" | grep -q 1 \
  || pg "psql -q -c \"CREATE ROLE attendees LOGIN SUPERUSER PASSWORD 'attendees'\""
pg "psql -q -tc \"SELECT 1 FROM pg_database WHERE datname = 'attendees'\"" | grep -q 1 || pg "createdb -O attendees attendees"
pg "pg_restore --no-owner --role=attendees -d attendees /mnt/db/db.dump" 2>/tmp/restore.log || true
grep -v "must be owner of extension\|COMMENT ON EXTENSION\|errors ignored on restore\|Command was:\|while PROCESSING TOC\|from TOC entry" /tmp/restore.log | head -20 || true
pg "psql -q -d attendees -c ANALYZE"
echo "attendees: $(pg "psql -At -d attendees -c 'select count(*) from persons_attendees'"); $(postgres --version)"

t sessions
/opt/venv/bin/python manage.py create_demo_sessions golden_data_organizer golden_member --out /mnt/out/sessions.json >/dev/null
t done
