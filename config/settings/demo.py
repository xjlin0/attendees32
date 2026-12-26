"""Settings for the in-browser demo: one machine (Postgres and gunicorn only), no Redis, no Celery workers, no outgoing mail."""
from .base import *  # noqa
from .base import env

ENV_NAME = "demo"
DEBUG = False
SECRET_KEY = env("DJANGO_SECRET_KEY", default="demo-only-not-secret-the-machine-runs-in-the-visitors-browser")
ALLOWED_HOSTS = ["*"]
# The demo's pages live under a path of the static site (e.g. /attendees32/app on GitHub Pages): the relay hands
# Django the path below it, and everything Django generates (links, redirects, static files) carries the prefix.
FORCE_SCRIPT_NAME = env("DEMO_URL_PREFIX", default="").rstrip("/") or None
STATIC_URL = f"{FORCE_SCRIPT_NAME or ''}/static/"
# The demo page shows the app in an iframe of its own origin.
X_FRAME_OPTIONS = "SAMEORIGIN"
# Keep database connections between requests, as production does: a new Postgres backend per request costs little
# on a server but a large share of a request's time in an emulated machine.
DATABASES["default"]["CONN_MAX_AGE"] = env.int("CONN_MAX_AGE", default=600)  # noqa F405
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True  # noqa F405
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": ""}}
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
CELERY_TASK_ALWAYS_EAGER = True
CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"  # base takes the broker URL, which is no result backend
CELERY_TASK_EAGER_PROPAGATES = True
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}
COMPRESS_ENABLED = False
# create_demo_sessions: the demo's personas start signed in (their passwords are published with the demo).
DEMO_SESSIONS_ALLOWED = True
DEMO_SESSION_AGE = 10 * 365 * 24 * 3600
LOGGING = {"version": 1, "disable_existing_loggers": False,
           "handlers": {"console": {"class": "logging.StreamHandler"}},
           "root": {"level": "WARNING", "handlers": ["console"]}}
