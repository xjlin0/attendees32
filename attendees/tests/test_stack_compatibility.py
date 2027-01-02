import importlib

import kombu
import pgtrigger
from kombu.transport.redis import Channel as RedisChannel


class TestStackCompatibility:
    """Smoke checks catching dependency mismatches across Celery, Kombu, Redis, Flower, and pgtrigger."""

    def test_kombu_redis_transport_matches_installed_redis_version(self):
        # kombu.transport.redis.Channel._get_client validates redis-py version compatibility
        # without requiring a live Redis socket connection.
        conn = kombu.Connection("redis://localhost:6379/0")
        channel = RedisChannel.__new__(RedisChannel)
        channel.connection = conn
        client_cls = channel._get_client()
        assert client_cls is not None

    def test_celery_beat_and_flower_modules_import_cleanly(self):
        from config.celery_app import app as celery_app
        from django_celery_beat.schedulers import DatabaseScheduler
        from flower.app import Flower

        assert celery_app is not None
        assert DatabaseScheduler is not None
        assert Flower is not None
        assert importlib.import_module("pghistory.models").Events is not None

    def test_pgtrigger_registry_is_populated(self):
        triggers = list(pgtrigger.registered())
        assert len(triggers) > 0

    def test_packaging_is_pinned_in_base_requirements(self):
        # kombu.transport.redis imports packaging.version.Version; production images
        # do not install pytest/Sphinx, so base.txt must pin packaging directly.
        import packaging.version

        assert packaging.version.Version("1.0")
        with open("requirements/base.txt", encoding="utf-8") as f:
            lines = [line.strip() for line in f if line.strip() and not line.strip().startswith("#")]
        assert any(line.startswith("packaging==") for line in lines)
