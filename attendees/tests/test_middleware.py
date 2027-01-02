from datetime import datetime, timedelta

import pytest
from django.utils import timezone
from django.middleware.common import BrokenLinkEmailsMiddleware
from django.http import HttpResponse
from django.test import RequestFactory
from attendees.middleware import (
    ContentSecurityPolicyMiddleware,
    Early404Middleware,
    EarlyApiAuthMiddleware,
    TimezoneMiddleware,
    XForwardedForMiddleware,
)
from attendees.utils.staticfiles import NoSourceMapCompressedManifestStaticFilesStorage

class TestTimezoneMiddleware:
    def test_timezone_middleware_with_cookie(self):
        # Mock get_response function
        def get_response(request):
            return "response"

        middleware = TimezoneMiddleware(get_response)
        rf = RequestFactory()
        request = rf.get('/')
        
        # Set the timezone cookie
        request.COOKIES['timezone'] = 'Asia/Taipei'
        
        middleware(request)
        
        # Check if the timezone was activated correctly
        assert timezone.get_current_timezone_name() == 'Asia/Taipei'

    def test_timezone_middleware_default(self, settings):
        # Set a default timezone in settings
        settings.CLIENT_DEFAULT_TIME_ZONE = 'America/New_York'
        
        def get_response(request):
            return "response"

        middleware = TimezoneMiddleware(get_response)
        rf = RequestFactory()
        request = rf.get('/')
        
        # No cookie set
        middleware(request)
        
        # Check if the default timezone was activated
        assert timezone.get_current_timezone_name() == 'America/New_York'

    @pytest.mark.parametrize("moment, offset", [
        (datetime(2024, 1, 15, 10, 0), timedelta(hours=-8)),
        (datetime(2024, 7, 15, 10, 0), timedelta(hours=-7)),
    ])
    def test_naive_datetimes_get_the_zones_real_offset(self, moment, offset):
        """A naive datetime from a form or an API call is taken in the active zone. A pytz zone there would give
        it local mean time (-07:53 for Los Angeles) without any error."""
        request = RequestFactory().get('/')
        request.COOKIES['timezone'] = 'America%2FLos_Angeles'
        aware = TimezoneMiddleware(lambda r: timezone.make_aware(moment))(request)
        assert aware.utcoffset() == offset


    @pytest.mark.parametrize("bad_tz", ["Invalid/Zone", "../../etc/passwd", "not a timezone"])
    def test_invalid_timezone_cookie_falls_back_to_default(self, settings, bad_tz):
        settings.CLIENT_DEFAULT_TIME_ZONE = "America/Los_Angeles"
        request = RequestFactory().get("/")
        request.COOKIES["timezone"] = bad_tz
        response = TimezoneMiddleware(lambda r: "ok")(request)
        assert response == "ok"
        assert timezone.get_current_timezone_name() == "America/Los_Angeles"


class TestXForwardedForMiddleware:
    def test_x_forwarded_for_middleware_single_ip(self):
        def get_response(request):
            return "response"

        middleware = XForwardedForMiddleware(get_response)
        rf = RequestFactory()
        request = rf.get('/', REMOTE_ADDR='172.24.0.1', HTTP_X_FORWARDED_FOR='203.0.113.55')

        middleware(request)
        assert request.META['REMOTE_ADDR'] == '203.0.113.55'

    def test_x_forwarded_for_middleware_ignores_spoofed_leftmost_ip(self, settings):
        settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}
        middleware = XForwardedForMiddleware(lambda r: "response")
        request = RequestFactory().get(
            '/',
            REMOTE_ADDR='127.0.0.1',
            HTTP_X_FORWARDED_FOR='1.2.3.4, 203.0.113.55',
        )

        middleware(request)
        assert request.META['REMOTE_ADDR'] == '203.0.113.55'

    def test_x_forwarded_for_middleware_multiple_trusted_proxies(self, settings):
        settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "NUM_PROXIES": 2}
        middleware = XForwardedForMiddleware(lambda r: "response")
        request = RequestFactory().get(
            '/',
            REMOTE_ADDR='172.24.0.1',
            HTTP_X_FORWARDED_FOR='9.9.9.9, 198.51.100.22, 172.24.0.1',
        )

        middleware(request)
        assert request.META['REMOTE_ADDR'] == '198.51.100.22'

    def test_x_forwarded_for_middleware_no_header(self):
        def get_response(request):
            return "response"

        middleware = XForwardedForMiddleware(get_response)
        rf = RequestFactory()
        request = rf.get('/', REMOTE_ADDR='127.0.0.1')

        middleware(request)
        assert request.META['REMOTE_ADDR'] == '127.0.0.1'


class TestEarlyApiAuthMiddleware:
    TOKEN = "0123456789abcdef0123456789abcdef01234567"

    def _call(self, path="/persons/api/attendee_attendings/", **extra):
        def get_response(request):
            return "passed through"

        request = RequestFactory().get(path, **extra)
        return EarlyApiAuthMiddleware(get_response)(request)

    def test_an_api_request_without_credentials_is_refused(self):
        response = self._call()
        assert response.status_code == 403

    @pytest.mark.parametrize("header", ["Token null", "Token undefined", "Token ", "Bearer x", "Token " + "g" * 40])
    def test_a_malformed_token_is_refused(self, header):
        assert self._call(HTTP_AUTHORIZATION=header).status_code == 403

    def test_a_well_formed_token_passes_through(self):
        assert self._call(HTTP_AUTHORIZATION=f"Token {self.TOKEN}") == "passed through"

    def test_a_well_formed_session_cookie_passes_through(self, settings):
        request = RequestFactory().get("/persons/api/attendee_attendings/")
        request.COOKIES[settings.SESSION_COOKIE_NAME] = "abcdefghijklmnopqrstuvwxyz012345"
        assert EarlyApiAuthMiddleware(lambda r: "passed through")(request) == "passed through"

    def test_a_malformed_session_cookie_is_refused(self, settings):
        request = RequestFactory().get("/persons/api/attendee_attendings/")
        request.COOKIES[settings.SESSION_COOKIE_NAME] = "null"
        assert EarlyApiAuthMiddleware(lambda r: "passed through")(request).status_code == 403

    @pytest.mark.parametrize("path", ["/", "/accounts/login/", "/auth-token/", "/persons/attendees/"])
    def test_other_paths_are_untouched(self, path):
        assert self._call(path=path) == "passed through"


class TestApiRefusalNeedsNoDatabase:
    """Through the whole middleware stack, with database access forbidden:
    pytest-django fails the test if anything opens a connection."""

    @pytest.mark.parametrize("path", [
        "/persons/api/attendee_attendings/",
        "/occasions/api/organization_meets/",
        "/whereabouts/api/user_divisions/",
        "/api/users/",
    ])
    def test_an_anonymous_api_call_is_refused_without_a_query(self, client, path):
        assert client.get(path).status_code == 403

    def test_a_null_token_is_refused_without_a_query(self, client):
        response = client.get("/persons/api/attendee_attendings/", HTTP_AUTHORIZATION="Token null")
        assert response.status_code == 403


class TestEarly404AndSourceMapProtection:
    @pytest.mark.parametrize("path", [
        "/static/bootstrap/bootstrap.bundle.min.js.map",
        "/static/bootstrap/bootstrap.min.css.MAP",
        "/anything.js.map",
        "/static/fontawesome/solid.min.31481f2e7887.jsstatic/fontawesome/solid.min.31481f2e7887.js",
        "/static/CACHE/js/output.092f30260a7e.jsstatic/CACHE/js/output.092f30260a7e.js",
        "/static/nonexistent.js",
    ])
    def test_unmatched_static_and_map_requests_return_404_when_debug_is_false(self, settings, path):
        settings.DEBUG = False
        called = False

        def get_response(request):
            nonlocal called
            called = True
            return "passed through"

        request = RequestFactory().get(path)
        response = Early404Middleware(get_response)(request)
        assert response.status_code == 404
        assert not called

    def test_unmatched_static_returns_404_with_force_script_name(self, settings):
        settings.DEBUG = False
        settings.FORCE_SCRIPT_NAME = "/attendees32/app"
        settings.STATIC_URL = "/attendees32/app/static/"
        request = RequestFactory().get("/static/missing.js")
        response = Early404Middleware(lambda r: "passed through")(request)
        assert response.status_code == 404

    @pytest.mark.parametrize("path", [
        "/static/bootstrap/bootstrap.bundle.min.js.map",
        "/static/fontawesome/solid.min.js",
    ])
    def test_static_and_map_requests_pass_through_when_debug_is_true(self, settings, path):
        settings.DEBUG = True
        request = RequestFactory().get(path)
        response = Early404Middleware(lambda r: "passed through")(request)
        assert response == "passed through"

    @pytest.mark.parametrize("path", [
        "/static/bootstrap/bootstrap.bundle.min.js.map",
        "/static/fontawesome/solid.min.31481f2e7887.jsstatic/fontawesome/solid.min.31481f2e7887.js",
    ])
    def test_unmatched_static_needs_no_db_or_broken_link_email_when_debug_is_false(
        self, settings, client, mailoutbox, path
    ):
        settings.DEBUG = False
        settings.MANAGERS = [("Admin", "admin@example.com")]
        response = client.get(
            path,
            HTTP_REFERER="http://testserver/static/fontawesome/solid.min.31481f2e7887.js",
        )
        assert response.status_code == 404
        assert len(mailoutbox) == 0

    @pytest.mark.parametrize("path", [
        "/static/bootstrap/bootstrap.bundle.min.js.map",
        "/static/bootstrap/src/popover",
        "/static/bootstrap/dom/event-handler",
        "/static/bootstrap/util/index",
        "/static/dom/selector-engine",
        "/static/util/backdrop",
        "/favicon.ico",
        "/robots.txt",
    ])
    def test_ignorable_404_urls_suppress_broken_link_emails(self, path):
        middleware = BrokenLinkEmailsMiddleware(lambda r: None)
        assert middleware.is_ignorable_request(
            RequestFactory().get(path), path, "attendees.example.org", "https://attendees.example.org/"
        )

    def test_real_page_404_is_not_ignored(self):
        middleware = BrokenLinkEmailsMiddleware(lambda r: None)
        assert not middleware.is_ignorable_request(
            RequestFactory().get("/occasions/nonexistent-page/"),
            "/occasions/nonexistent-page/",
            "attendees.example.org",
            "https://attendees.example.org/",
        )

    def test_no_source_map_storage_skips_source_mapping_url_patterns(self):
        all_patterns = str(NoSourceMapCompressedManifestStaticFilesStorage.patterns)
        assert "sourceMappingURL" not in all_patterns
        assert "url(" in all_patterns
        assert "@import" in all_patterns


class TestContentSecurityPolicyMiddleware:
    def test_application_page_sets_strict_default_and_script_src(self, settings):
        settings.X_FRAME_OPTIONS = "DENY"
        settings.ADMIN_URL = "admin123/"
        settings.SENTRY_FRONTEND_LIB = ""
        settings.SENTRY_DSN = ""

        request = RequestFactory().get("/persons/attendees/")
        response = ContentSecurityPolicyMiddleware(lambda r: HttpResponse("ok"))(request)
        policy = response.headers["Content-Security-Policy"]

        assert "default-src 'self'" in policy
        assert "script-src 'self' https://unpkg.com" in policy
        assert "script-src 'self' https://unpkg.com 'unsafe-inline'" not in policy
        assert "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com" in policy
        assert "img-src 'self' data: blob:" in policy
        assert "font-src 'self' data:" in policy
        assert "connect-src 'self' https://cdnjs.cloudflare.com" in policy
        assert "object-src 'none'" in policy
        assert "base-uri 'self'" in policy
        assert "frame-ancestors 'none'" in policy

    def test_admin_page_allows_unsafe_inline_for_admin_widgets(self, settings):
        settings.X_FRAME_OPTIONS = "SAMEORIGIN"
        settings.ADMIN_URL = "secret-admin/"
        settings.SENTRY_FRONTEND_LIB = ""
        settings.SENTRY_DSN = ""

        request = RequestFactory().get("/secret-admin/users/user/")
        response = ContentSecurityPolicyMiddleware(lambda r: HttpResponse("ok"))(request)
        policy = response.headers["Content-Security-Policy"]

        assert "script-src 'self' https://unpkg.com 'unsafe-inline'" in policy
        assert "frame-ancestors 'self'" in policy

    def test_sentry_origins_included_without_leaking_dsn_credentials(self, settings):
        settings.ADMIN_URL = "admin123/"
        settings.SENTRY_FRONTEND_LIB = "https://js.sentry-cdn.com/abc123.min.js"
        settings.SENTRY_DSN = "https://secretpublickey@o12345.ingest.us.sentry.io/999"

        request = RequestFactory().get("/persons/attendees/")
        response = ContentSecurityPolicyMiddleware(lambda r: HttpResponse("ok"))(request)
        policy = response.headers["Content-Security-Policy"]

        assert "https://js.sentry-cdn.com" in policy
        assert "https://browser.sentry-cdn.com" in policy
        assert "https://o12345.ingest.us.sentry.io" in policy
        assert "worker-src 'self' blob:" in policy
        assert "secretpublickey" not in policy

    def test_existing_csp_header_is_preserved(self):
        def get_response(request):
            resp = HttpResponse("ok")
            resp.headers["Content-Security-Policy"] = "default-src 'none'"
            return resp

        request = RequestFactory().get("/")
        response = ContentSecurityPolicyMiddleware(get_response)(request)
        assert response.headers["Content-Security-Policy"] == "default-src 'none'"



