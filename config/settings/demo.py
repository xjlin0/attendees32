"""Settings for the in-browser demo: one machine (Postgres and gunicorn only), no Redis, no Celery workers, no outgoing mail."""
from .base import *  # noqa
from .base import env

ENV_NAME = "demo"
DEBUG = False
SECRET_KEY = env("DJANGO_SECRET_KEY", default="demo-only-not-secret-the-machine-runs-in-the-visitors-browser")
ALLOWED_HOSTS = ["*"]
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": ""}}
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"
COMPRESS_ENABLED = False
LOGGING = {"version": 1, "disable_existing_loggers": False,
           "handlers": {"console": {"class": "logging.StreamHandler"}},
           "root": {"level": "WARNING", "handlers": ["console"]}}
