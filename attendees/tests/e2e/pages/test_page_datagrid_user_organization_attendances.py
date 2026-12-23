"""The datagrid_user_organization_attendances page against the golden congregation."""

import pytest

pytestmark = pytest.mark.django_db


class TestDatagridUserOrganizationAttendances:
    def test_a_parent_can_open_their_family_attendances(self, golden, login):
        client = login("golden_member")
        response = client.get("/occasions/datagrid_user_organization_attendances/")
        assert response.status_code == 200

    def test_the_page_mounts_the_vue_app_and_tells_it_who_may_write(self, golden, login):
        html = login("golden_member").get(
            "/occasions/datagrid_user_organization_attendances/"
        ).content.decode()
        assert "js/bundles/personal_attendances.bundle.js" in html
        assert 'data-user-can-write="false"' in html
        assert "data-series-attendances-endpoint=" in html
