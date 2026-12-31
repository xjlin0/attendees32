from allauth.account.authentication import get_authentication_records
from allauth.mfa.utils import is_mfa_enabled
from django.conf import settings
from django.contrib.admin import AdminSite
from django.contrib.auth import REDIRECT_FIELD_NAME
from django.shortcuts import redirect
from django.urls import reverse
from django.utils.http import urlencode


def passed_mfa(request):
    """Whether a second factor or passkey was used in this session; always when DJANGO_MFA_ENFORCED is off."""
    return not getattr(settings, "MFA_ENFORCED", False) or any(
        record.get("method") == "mfa" for record in get_authentication_records(request)
    )


class AttendeesAdminSite(AdminSite):
    """
    The admin site, which with DJANGO_MFA_ENFORCED takes more than a password: its own login form knows nothing of the
    second factor, so signing in happens on the site's login page. Every admin page, the database backup included,
    checks has_permission().
    """

    def has_permission(self, request):
        return super().has_permission(request) and passed_mfa(request)

    def login(self, request, extra_context=None):
        if passed_mfa(request):
            return super().login(request, extra_context)
        back = request.GET.get(REDIRECT_FIELD_NAME) or reverse("admin:index", current_app=self.name)
        if not request.user.is_authenticated:
            page = "account_login"
        elif is_mfa_enabled(request.user):
            page = "mfa_reauthenticate"  # signed in before the second factor was set up
        else:
            page = "mfa_index"
        return redirect(f"{reverse(page)}?{urlencode({REDIRECT_FIELD_NAME: back})}")
