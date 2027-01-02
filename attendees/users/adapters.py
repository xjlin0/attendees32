import logging
import smtplib
from typing import Any

from allauth.account.adapter import DefaultAccountAdapter
from allauth.core import context as allauth_context
from allauth.mfa.utils import is_mfa_enabled
from allauth.socialaccount.adapter import DefaultSocialAccountAdapter
from django.conf import settings
from django.contrib import messages
from django.http import HttpRequest
from django.urls import reverse

try:
    from anymail.exceptions import AnymailError
except ImportError:  # pragma: no cover
    class AnymailError(Exception):
        pass

logger = logging.getLogger(__name__)


class AccountAdapter(DefaultAccountAdapter):
    def is_open_for_signup(self, request: HttpRequest):
        return getattr(settings, "ACCOUNT_ALLOW_REGISTRATION", True)

    def get_login_redirect_url(self, request):
        if getattr(settings, "MFA_ENFORCED", False) and not is_mfa_enabled(request.user):
            return reverse("mfa_index")
        return super().get_login_redirect_url(request)

    def send_mail(self, template_prefix: str, email: str, context: dict) -> None:
        # Never send "unknown account" emails to arbitrary non-member addresses:
        # allauth still returns the identical confirmation redirect (preventing enumeration)
        # without burning Mailgun quota or crashing when mail limits are reached.
        if template_prefix == "account/email/unknown_account":
            return
        try:
            super().send_mail(template_prefix, email, context)
        except (AnymailError, smtplib.SMTPException, OSError):
            logger.exception("Failed to send account email (%s)", template_prefix)
            request = context.get("request") or getattr(allauth_context, "request", None)
            if request is not None:
                messages.error(
                    request,
                    "Unable to send email right now. Please try again later or contact an administrator.",
                )


class SocialAccountAdapter(DefaultSocialAccountAdapter):
    def is_open_for_signup(self, request: HttpRequest, sociallogin: Any):
        return getattr(settings, "ACCOUNT_ALLOW_REGISTRATION", True)
