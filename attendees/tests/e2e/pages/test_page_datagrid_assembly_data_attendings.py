"""The datagrid_assembly_data_attendings page against the golden congregation."""

import pytest

from attendees.tests.golden.constants import AssemblySlugs
from attendees.tests.golden.constants import DIVISION_SLUGS

pytestmark = pytest.mark.django_db


class TestDatagridAssemblyDataAttendings:
    def test_it_mounts_the_vue_page_with_its_endpoints_and_choices(self, golden, login):
        client = login("golden_data_organizer")
        base = f"{DIVISION_SLUGS[5]}/{AssemblySlugs.CONGREGATION_DATA}"
        response = client.get(f"/persons/{base}/datagrid_assembly_data_attendings/")
        html = response.content.decode()

        assert response.status_code == 200
        assert "js/bundles/datagrid_assembly_data_attendings.bundle.js" in html
        assert f'data-attendings-endpoint="/persons/api/{base}/data_attendings/"' in html
        assert 'data-divisions-endpoint="/whereabouts/api/user_divisions/"' in html
        assert response.context["available_meets_json"]
        assert response.context["available_characters_json"]
        assert "code.jquery.com" not in html and "cdn3.devexpress.com" not in html
