"""The roster page against the golden congregation."""

import pytest

pytestmark = pytest.mark.django_db


class TestRoster:
    def test_the_roster_page_renders_for_a_coworker(self, golden, login):
        client = login("golden_children_coworker")
        assert client.get("/occasions/roster/").status_code == 200

    def test_the_page_mounts_the_vue_app_with_its_endpoints(self, golden, login):
        html = login("golden_children_coworker").get("/occasions/roster/").content.decode()
        assert "js/bundles/roll_call.bundle.js" in html
        assert 'id="app"' in html
        for name in (
            "attendances", "attendings", "gatherings", "characters", "teams", "categories",
            "meets-endpoint-by-slug",
        ):
            assert name in html
