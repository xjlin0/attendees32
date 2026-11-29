# The app in the demo machine (demo/scripts/build-vm.mjs, machine 2), on the system image: the code in /app, its
# static files (also copied to /mnt/out/static for the site), the golden congregation restored from the build's
# dump, statistics, and the personas' sessions (/mnt/out/sessions.json). Mounts: /mnt/app (the code), /mnt/db
# (db.dump), /mnt/out. Environment: DEMO_URL_PREFIX, REPO_VERSION.
set -euo pipefail
t() { echo "== $(date +%T) $*"; }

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

t database
pg_ctlcluster 17 main status >/dev/null 2>&1 || pg_ctlcluster 17 main start  # the machine's init may have started it
su postgres -c "pg_restore --no-owner --role=attendees -d attendees /mnt/db/db.dump" 2>/tmp/restore.log || true
grep -v "must be owner of extension\|COMMENT ON EXTENSION\|errors ignored on restore\|Command was:\|while PROCESSING TOC\|from TOC entry" /tmp/restore.log | head -20 || true
su postgres -c "psql -q -d attendees -c ANALYZE"
echo "attendees: $(su postgres -c "psql -At -d attendees -c 'select count(*) from persons_attendees'")"

t sessions
/opt/venv/bin/python manage.py create_demo_sessions golden_data_organizer golden_member --out /mnt/out/sessions.json >/dev/null
t done
