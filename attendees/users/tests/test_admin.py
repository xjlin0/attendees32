import pghistory
import pytest
from django.urls import reverse

from attendees.users.models import User
from attendees.whereabouts.models import Organization

pytestmark = pytest.mark.django_db


class TestUserAdmin:
    def test_changelist(self, admin_client):
        url = reverse("admin:users_user_changelist")
        response = admin_client.get(url)
        assert response.status_code == 200

    def test_search(self, admin_client):
        url = reverse("admin:users_user_changelist")
        response = admin_client.get(url, data={"q": "test"})
        assert response.status_code == 200

    def test_add(self, admin_client):
        Organization.objects.update_or_create(id=0, slug="a8dE2e_none", display_name="No organization assigned")
        url = reverse("admin:users_user_add")
        response = admin_client.get(url)
        assert response.status_code == 200

        response = admin_client.post(
            url,
            data={
                "username": "test",
                "password1": "My_R@ndom-P@ssw0rd",
                "password2": "My_R@ndom-P@ssw0rd",
            },
        )
        assert response.status_code == 302
        assert User.objects.filter(username="test").exists()

    def test_view_user(self, admin_client):
        user = User.objects.get(username="admin")
        url = reverse("admin:users_user_change", kwargs={"object_id": user.pk})
        response = admin_client.get(url)
        assert response.status_code == 200

    def test_pghistory_admin_history_page(self, admin_client):
        user = User.objects.get(username="admin")
        with pghistory.context(user=user.pk, url="/admin/test-history/"):
            user.name = "Admin History Verified"
            user.save()

        events = list(pghistory.models.Events.objects.tracks(user).order_by("pgh_created_at"))
        assert any(e.pgh_label == "user.snapshot" for e in events)
        assert any(
            isinstance(e.pgh_context, dict) and e.pgh_context.get("user") == user.pk
            for e in events
        )

        url = reverse("admin:users_user_history", kwargs={"object_id": user.pk})
        response = admin_client.get(url)
        assert response.status_code == 200
        html = response.content.decode("utf-8")
        assert 'id="change-history"' in html
        assert f"by {user.username}" in html
        assert ">Context<" in html
        assert ">Data<" in html
        assert ">Changes<" in html
        assert "Admin History Verified" in html
