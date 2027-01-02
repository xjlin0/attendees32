import pytest
from django.conf import settings
from django.contrib import messages
from django.contrib.auth.models import AnonymousUser
from django.contrib.messages.middleware import MessageMiddleware
from django.contrib.sessions.middleware import SessionMiddleware
from django.http import HttpRequest, HttpResponseRedirect
from django.test import RequestFactory
from django.urls import reverse

from attendees.users.forms import UserChangeForm
from attendees.users.models import User
from attendees.users.tests.factories import UserFactory
from attendees.users.views import UserRedirectView, UserUpdateView, user_detail_view

pytestmark = pytest.mark.django_db


class TestUserUpdateView:
    """
    TODO:
        extracting view initialization code as class-scoped fixture
        would be great if only pytest-django supported non-function-scoped
        fixture db access -- this is a work-in-progress for now:
        https://github.com/pytest-dev/pytest-django/pull/258
    """

    def dummy_get_response(self, request: HttpRequest):
        return None

    def test_get_success_url(self, user: User, rf: RequestFactory):
        view = UserUpdateView()
        request = rf.get("/fake-url/")
        request.user = user

        view.request = request

        assert view.get_success_url() == f"/users/{user.username}/"

    def test_get_object(self, user: User, rf: RequestFactory):
        view = UserUpdateView()
        request = rf.get("/fake-url/")
        request.user = user

        view.request = request

        assert view.get_object() == user

    def test_form_valid(self, user: User, rf: RequestFactory):
        view = UserUpdateView()
        request = rf.get("/fake-url/")

        # Add the session/message middleware to the request
        SessionMiddleware(self.dummy_get_response).process_request(request)
        MessageMiddleware(self.dummy_get_response).process_request(request)
        request.user = user

        view.request = request

        # Initialize the form
        form = UserChangeForm()
        form.cleaned_data = []
        view.form_valid(form)

        messages_sent = [m.message for m in messages.get_messages(request)]
        assert messages_sent == ["Information successfully updated"]


class TestUserRedirectView:
    def test_get_redirect_url(self, user: User, rf: RequestFactory):
        view = UserRedirectView()
        request = rf.get("/fake-url")
        request.user = user

        view.request = request

        assert view.get_redirect_url() == f"/users/{user.username}/"


class TestUserDetailView:
    def test_authenticated(self, user: User, rf: RequestFactory):
        request = rf.get("/fake-url/")
        request.user = user

        response = user_detail_view(request, username=user.username)

        assert response.status_code == 200

    def test_authenticated_cannot_view_other_user(self, user: User, rf: RequestFactory):
        from django.http import Http404

        request = rf.get("/fake-url/")
        request.user = UserFactory()

        with pytest.raises(Http404):
            user_detail_view(request, username=user.username)

    def test_not_authenticated(self, user: User, rf: RequestFactory):
        request = rf.get("/fake-url/")
        request.user = AnonymousUser()

        response = user_detail_view(request, username=user.username)
        login_url = reverse(settings.LOGIN_URL)

        assert isinstance(response, HttpResponseRedirect)
        assert response.status_code == 302
        assert response.url == f"{login_url}?next=/fake-url/"


class TestAccountAdapterEmailSafety:
    def test_magic_code_for_unknown_email_sends_no_mail_and_does_not_500(self, client, mailoutbox):
        response = client.post(
            "/accounts/login/code/",
            {"email": "not_a_member@example.com"},
            follow=True,
        )
        assert response.status_code == 200
        assert response.redirect_chain[-1][0].endswith("/accounts/login/code/confirm/")
        assert len(mailoutbox) == 0
        assert b"If an account exists for not_a_member@example.com, a sign-in code has been sent." in response.content

    def test_magic_code_handles_mail_backend_failure_without_500(self, client, user: User, monkeypatch):
        from anymail.exceptions import AnymailRequestsAPIError
        from django.core.mail import EmailMessage

        def boom(*args, **kwargs):
            raise AnymailRequestsAPIError("Mailgun quota exceeded")

        monkeypatch.setattr(EmailMessage, "send", boom)
        response = client.post(
            "/accounts/login/code/",
            {"email": user.email},
        )
        assert response.status_code == 302
        assert response.url.endswith("/accounts/login/code/confirm/")

