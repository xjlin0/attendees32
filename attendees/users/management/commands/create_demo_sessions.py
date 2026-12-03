"""Sign the in-browser demo's personas in ahead of time.

    python manage.py create_demo_sessions golden_data_organizer golden_member --out sessions.json

Writes {username: session key} as JSON. The demo build runs this before it takes the machine's snapshot, so
the sessions are in the snapshot's database, and the page hands the visitor the chosen persona's session
cookie instead of a sign-in form: in an emulated machine a sign-in costs a few seconds, and the demo's
passwords are public anyway.

Each session is the one a real sign-in makes (django.contrib.auth.login), lasting DEMO_SESSION_AGE seconds.
It refuses to run unless DEMO_SESSIONS_ALLOWED is set: nowhere but a demo may sessions be made without
passwords.
"""

import json

from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.contrib.sessions.middleware import SessionMiddleware
from django.core.management.base import BaseCommand, CommandError
from django.http import HttpResponse
from django.test import RequestFactory


class Command(BaseCommand):
    help = "Create signed-in sessions for the demo's personas (demo settings only)"

    def add_arguments(self, parser):
        parser.add_argument("usernames", nargs="+")
        parser.add_argument("--out", required=True, help="write {username: session key} JSON here")

    def handle(self, *args, **options):
        if not getattr(settings, "DEMO_SESSIONS_ALLOWED", False):
            raise CommandError("DEMO_SESSIONS_ALLOWED is not set: this only runs with the demo's settings")
        User = get_user_model()
        sessions = {}
        for username in options["usernames"]:
            user = User.objects.filter(username=username, is_active=True).first()
            if user is None:
                raise CommandError(f"no active user {username}")
            request = RequestFactory().get("/")
            SessionMiddleware(lambda r: HttpResponse()).process_request(request)
            login(request, user, backend="django.contrib.auth.backends.ModelBackend")
            request.session.set_expiry(getattr(settings, "DEMO_SESSION_AGE", 10 * 365 * 24 * 3600))
            request.session.save()
            sessions[username] = request.session.session_key
        with open(options["out"], "w") as out:
            json.dump(sessions, out, indent=1)
        self.stdout.write(self.style.SUCCESS(f"{len(sessions)} demo sessions written to {options['out']}"))
