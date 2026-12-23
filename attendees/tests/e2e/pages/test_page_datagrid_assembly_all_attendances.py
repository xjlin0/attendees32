"""The datagrid_assembly_all_attendances page against the golden congregation."""

import pytest

from attendees.tests.golden.constants import AssemblySlugs
from attendees.tests.golden.constants import DIVISION_SLUGS

pytestmark = pytest.mark.django_db


class TestDatagridAssemblyAllAttendances:
    def test_it_mounts_the_vue_page_with_its_endpoints_and_choices(self, golden, login):
        client = login("golden_children_organizer")
        base = f"{DIVISION_SLUGS[3]}/{AssemblySlugs.JUNIOR_REGULAR}"
        response = client.get(f"/occasions/{base}/datagrid_assembly_all_attendances/")
        html = response.content.decode()

        assert response.status_code == 200
        assert "js/bundles/datagrid_assembly_all_attendances.bundle.js" in html
        assert f'data-attendances-endpoint="/occasions/api/{base}/assembly_meet_attendances/"' in html
        assert 'data-categories-endpoint="/persons/api/all_categories/"' in html
        names = {meet["display_name"] for meet in response.context["available_meets_json"]}
        assert {"The Rock", "Little foot"} <= names
        assert response.context["available_characters_json"]
        assert "code.jquery.com" not in html and "cdn3.devexpress.com" not in html
