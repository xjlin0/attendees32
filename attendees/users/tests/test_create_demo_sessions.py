import json

import pytest
from django.contrib.auth import SESSION_KEY
from django.contrib.sessions.backends.db import SessionStore
from django.core.management import CommandError, call_command
from django.test import override_settings


@pytest.mark.django_db
class TestCreateDemoSessions:
    def test_refuses_outside_the_demo(self, user, tmp_path):
        with override_settings(DEMO_SESSIONS_ALLOWED=False):
            with pytest.raises(CommandError, match="DEMO_SESSIONS_ALLOWED"):
                call_command("create_demo_sessions", user.username, "--out", str(tmp_path / "s.json"))
        assert not (tmp_path / "s.json").exists()

    def test_writes_a_signed_in_session_per_user(self, user, tmp_path):
        out = tmp_path / "s.json"
        with override_settings(DEMO_SESSIONS_ALLOWED=True, DEMO_SESSION_AGE=3600):
            call_command("create_demo_sessions", user.username, "--out", str(out))
        sessions = json.loads(out.read_text())
        assert list(sessions) == [user.username]
        session = SessionStore(session_key=sessions[user.username])
        assert session[SESSION_KEY] == str(user.pk)
        assert 3500 < session.get_expiry_age() <= 3600

    def test_unknown_user_is_an_error(self, tmp_path):
        with override_settings(DEMO_SESSIONS_ALLOWED=True):
            with pytest.raises(CommandError, match="no active user"):
                call_command("create_demo_sessions", "nobody-here", "--out", str(tmp_path / "s.json"))
