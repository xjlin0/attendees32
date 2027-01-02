import re

from urllib import parse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from django.utils import timezone
# from django.utils.deprecation import MiddlewareMixin
from django.conf import settings


from django.urls import resolve, Resolver404
from django.http import HttpResponseNotFound, JsonResponse
from django.template.loader import render_to_string

class Early404Middleware:
    """
    Scans the requested URL against urls.py. If it doesn't match any valid path, 
    immediately returns a lightweight 404 response. This runs high in the middleware 
    stack to completely bypass DB queries caused by other middlewares (like pghistory).
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not settings.DEBUG:
            path = request.path_info
            static_url = settings.STATIC_URL
            if settings.FORCE_SCRIPT_NAME and static_url.startswith(settings.FORCE_SCRIPT_NAME):
                static_url = static_url[len(settings.FORCE_SCRIPT_NAME):]
            if path.lower().endswith(".map") or (static_url.startswith("/") and path.startswith(static_url)):
                return HttpResponseNotFound(render_to_string("404_light.html", request=None))
        try:
            resolve(request.path_info)
        except Resolver404:
            return HttpResponseNotFound(render_to_string("404_light.html", request=None))
        return self.get_response(request)


class EarlyApiAuthMiddleware:
    """
    Refuses API requests that carry no plausible credentials before anything
    touches the database, with the same 403 DRF would give.

    With ATOMIC_REQUESTS every request that reaches a view opens a database
    connection, whether or not it is then refused, and TokenAuthentication looks
    up any token it is sent, "Token null" included. A flood of such requests can
    use up every connection. So an API request must carry a session cookie
    shaped like a session key, or an Authorization header shaped like a DRF
    token; whether either is genuine is still DRF's call.
    """
    API_PATH = re.compile(r"^/(?:api|persons/api|occasions/api|whereabouts/api)/")
    TOKEN_HEADER = re.compile(r"^token [0-9a-f]{40}$", re.IGNORECASE)
    SESSION_KEY = re.compile(r"^[a-z0-9]{32}$")  # django.contrib.sessions key alphabet

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if self.API_PATH.match(request.path_info) and not self.has_plausible_credentials(request):
            return JsonResponse(
                {"detail": "Authentication credentials were not provided."}, status=403
            )
        return self.get_response(request)

    def has_plausible_credentials(self, request):
        session_key = request.COOKIES.get(settings.SESSION_COOKIE_NAME, "")
        authorization = request.META.get("HTTP_AUTHORIZATION", "")
        return bool(
            self.SESSION_KEY.match(session_key) or self.TOKEN_HEADER.match(authorization)
        )


class TimezoneMiddleware:

    # @staticmethod
    # def process_request(request):
    #     tzname = request.COOKIES.get('timezone') or settings.CLIENT_DEFAULT_TIME_ZONE
    #     timezone.activate(ZoneInfo(parse.unquote(tzname)))

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        tzname = request.COOKIES.get('timezone') or settings.CLIENT_DEFAULT_TIME_ZONE
        # zoneinfo, not pytz: Django 5 attaches the active zone to naive datetimes with replace(tzinfo=...), which
        # gives a pytz zone its local mean time (Los Angeles: -07:53) instead of standard or daylight time.
        try:
            tz = ZoneInfo(parse.unquote(tzname))
        except (ZoneInfoNotFoundError, ValueError, KeyError):
            tz = ZoneInfo(settings.CLIENT_DEFAULT_TIME_ZONE)
        timezone.activate(tz)
        return self.get_response(request)


class XForwardedForMiddleware:

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        xff = request.META.get("HTTP_X_FORWARDED_FOR")
        if xff:
            parts = [ip.strip() for ip in xff.split(",") if ip.strip()]
            if parts:
                num_proxies = getattr(settings, "REST_FRAMEWORK", {}).get("NUM_PROXIES") or 1
                num_proxies = max(1, int(num_proxies))
                request.META["REMOTE_ADDR"] = (
                    parts[-num_proxies] if len(parts) >= num_proxies else parts[0]
                )
        return self.get_response(request)


def _origin(url):
    if not url:
        return ""
    parsed = parse.urlsplit(url)
    if parsed.scheme and parsed.hostname:
        port = f":{parsed.port}" if parsed.port else ""
        return f"{parsed.scheme}://{parsed.hostname}{port}"
    return ""


class ContentSecurityPolicyMiddleware:
    """
    Sets a Content-Security-Policy header on every response.
    Application pages enforce default-src and script-src without 'unsafe-inline';
    Django admin paths permit 'unsafe-inline' only for third-party admin widgets
    such as django-json-widget.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if "Content-Security-Policy" in response.headers:
            return response

        ancestors = "'self'" if settings.X_FRAME_OPTIONS == "SAMEORIGIN" else "'none'"
        admin_prefix = "/" + str(getattr(settings, "ADMIN_URL", "admin/")).lstrip("/")
        is_admin = request.path_info.startswith(admin_prefix)

        script_sources = ["'self'", "https://unpkg.com"]
        sentry_lib_origin = _origin(getattr(settings, "SENTRY_FRONTEND_LIB", ""))
        if sentry_lib_origin:
            if sentry_lib_origin not in script_sources:
                script_sources.append(sentry_lib_origin)
            # Sentry's loader script on js.sentry-cdn.com dynamically fetches the SDK bundle from browser.sentry-cdn.com.
            if "https://browser.sentry-cdn.com" not in script_sources:
                script_sources.append("https://browser.sentry-cdn.com")
        if is_admin:
            script_sources.append("'unsafe-inline'")

        connect_sources = ["'self'", "https://cdnjs.cloudflare.com"]
        for url in (
            getattr(settings, "SENTRY_DSN", ""),
            getattr(settings, "SENTRY_FRONTEND_LIB", ""),
        ):
            origin = _origin(url)
            if origin and origin not in connect_sources:
                connect_sources.append(origin)
        if sentry_lib_origin:
            for sentry_origin in (
                "https://browser.sentry-cdn.com",
                "https://*.ingest.sentry.io",
                "https://*.ingest.us.sentry.io",
            ):
                if sentry_origin not in connect_sources:
                    connect_sources.append(sentry_origin)

        directives = [
            "default-src 'self'",
            f"script-src {' '.join(script_sources)}",
            "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com",
            "img-src 'self' data: blob:",
            "font-src 'self' data:",
            f"connect-src {' '.join(connect_sources)}",
            "worker-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            f"frame-ancestors {ancestors}",
        ]
        response.headers["Content-Security-Policy"] = "; ".join(directives)
        return response
