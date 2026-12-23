"""The datagrid_assembly_all_attendings page against the golden congregation."""

import pytest

from attendees.tests.golden.constants import AssemblySlugs
from attendees.tests.golden.constants import DIVISION_SLUGS

pytestmark = pytest.mark.django_db


class TestDatagridAssemblyAllAttendings:
    def test_the_assembly_attendings_page_lists_junior_meets(self, golden, login):
        client = login("golden_children_organizer")
        response = client.get(
            f"/persons/{DIVISION_SLUGS[3]}/{AssemblySlugs.JUNIOR_REGULAR}"
            "/datagrid_assembly_all_attendings/"
        )
        assert response.status_code == 200
        names = {meet["display_name"] for meet in response.context["available_meets_json"]}
        assert {"The Rock", "Little foot"} <= names

    def test_it_mounts_the_vue_page_with_its_endpoint_and_choices(self, golden, login):
        client = login("golden_children_organizer")
        base = f"{DIVISION_SLUGS[3]}/{AssemblySlugs.JUNIOR_REGULAR}"
        response = client.get(f"/persons/{base}/datagrid_assembly_all_attendings/")
        html = response.content.decode()

        assert "js/bundles/datagrid_assembly_all_attendings.bundle.js" in html
        assert f'data-attendings-endpoint="/persons/api/{base}/assembly_meet_attendings/"' in html
        assert 'id="organization-available-meets"' in html
        assert 'id="organization-available-characters"' in html
        assert "code.jquery.com" not in html and "cdn3.devexpress.com" not in html
