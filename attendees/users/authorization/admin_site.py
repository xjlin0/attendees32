from functools import update_wrapper

from allauth.account.authentication import get_authentication_records
from allauth.mfa.utils import is_mfa_enabled
from django.conf import settings
from django.contrib.admin import AdminSite
from django.contrib.auth import REDIRECT_FIELD_NAME
from django.http import Http404
from django.shortcuts import redirect
from django.urls import reverse
from django.utils.http import urlencode
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_protect

ADMIN_NEXT_SESSION_KEY = "_admin_post_mfa_next"


def passed_mfa(request):
    """Whether a second factor or passkey was used in this session; always when DJANGO_MFA_ENFORCED is off."""
    return not getattr(settings, "MFA_ENFORCED", False) or any(
        record.get("method") == "mfa" for record in get_authentication_records(request)
    )


class AttendeesAdminSite(AdminSite):
    """
    The admin site hides its existence (404) from unauthenticated and non-staff callers so
    its secret URL is never revealed via login redirects or query strings. For staff users
    who still need MFA under DJANGO_MFA_ENFORCED, the target admin path is stored in the
    server-side session and the redirect uses the neutral ``users:redirect`` endpoint.
    """

    @staticmethod
    def _is_active_staff(user):
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)

    def _safe_admin_target(self, target_path):
        admin_index = reverse("admin:index", current_app=self.name)
        if (
            isinstance(target_path, str)
            and target_path.startswith(admin_index)
            and not target_path.startswith("//")
        ):
            return target_path
        return admin_index

    def _redirect_for_mfa(self, request, target_path=None):
        request.session[ADMIN_NEXT_SESSION_KEY] = self._safe_admin_target(target_path)
        page = "mfa_reauthenticate" if is_mfa_enabled(request.user) else "mfa_index"
        neutral_next = reverse("users:redirect")
        return redirect(f"{reverse(page)}?{urlencode({REDIRECT_FIELD_NAME: neutral_next})}")

    def has_permission(self, request):
        return super().has_permission(request) and passed_mfa(request)

    def admin_view(self, view, cacheable=False):
        def inner(request, *args, **kwargs):
            if not self._is_active_staff(request.user):
                raise Http404
            if not passed_mfa(request):
                target_path = request.get_full_path() if request.method == "GET" else None
                return self._redirect_for_mfa(request, target_path=target_path)
            return view(request, *args, **kwargs)

        if not cacheable:
            inner = never_cache(inner)
        if not getattr(view, "csrf_exempt", False):
            inner = csrf_protect(inner)
        return update_wrapper(inner, view)

    def login(self, request, extra_context=None):
        if not self._is_active_staff(request.user):
            raise Http404
        target_path = request.GET.get(REDIRECT_FIELD_NAME)
        if passed_mfa(request):
            return redirect(self._safe_admin_target(target_path))
        return self._redirect_for_mfa(request, target_path=target_path)
