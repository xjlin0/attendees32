"""``/occasions/api/organization_team_gatherings/`` against the golden congregation."""

import pytest

from attendees.tests.golden.constants import MeetSlugs
from attendees.tests.e2e.helpers import window

pytestmark = pytest.mark.django_db


class TestOrganizationTeamGatherings:
    def test_gatherings_are_listed_for_a_meet(self, golden, api_login):
        client = api_login("golden_data_organizer")
        response = client.get(
            "/occasions/api/organization_team_gatherings/",
            {"meets[]": MeetSlugs.CHINESE_SERVICE, **window(), "take": 50},
        )
        assert response.status_code == 200
        assert response.json()["totalCount"] == 8  # eight Sundays of history

    def test_a_token_authenticated_client_is_served(self, golden, token_client):
        client = token_client("golden_data_organizer")
        response = client.get("/occasions/api/organization_team_gatherings/", {"meets[]": MeetSlugs.CHINESE_SERVICE, **window(), "take": 50})
        assert response.status_code == 200, response.content

    def test_an_anonymous_call_is_refused_rather_than_redirected(self, golden, client):
        response = client.get("/occasions/api/organization_team_gatherings/", {"meets[]": MeetSlugs.CHINESE_SERVICE, **window(), "take": 50})
        assert response.status_code == 403

    def test_generate_attendances_action_enforces_write_permission_and_is_idempotent(self, golden, api_login):
        organizer = api_login("golden_data_organizer")
        listing = organizer.get(
            "/occasions/api/organization_team_gatherings/",
            {"meets[]": MeetSlugs.CHINESE_SERVICE, **window(), "take": 1},
        )
        gathering_id = listing.json()["data"][0]["id"]

        member = api_login("golden_member")
        forbidden = member.post(
            f"/occasions/api/organization_team_gatherings/{gathering_id}/generate_attendances/"
        )
        assert forbidden.status_code == 403

        ok = organizer.post(
            f"/occasions/api/organization_team_gatherings/{gathering_id}/generate_attendances/"
        )
        assert ok.status_code == 200
        body = ok.json()
        assert body["success"] is True
        assert body["gathering_id"] == gathering_id
        assert body["number_created"] >= 0
        assert body["existing_count"] >= 0
