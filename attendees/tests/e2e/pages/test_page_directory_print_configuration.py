"""The directory_print_configuration page against the golden congregation."""

import pytest

pytestmark = pytest.mark.django_db


class TestDirectoryPrintConfiguration:
    def test_the_directory_configuration_page_lists_divisions(self, golden, login):
        client = login("golden_data_organizer")
        response = client.get("/persons/directory_print_configuration/")
        assert response.status_code == 200
        names = {division["display_name"] for division in response.context["divisions"]}
        assert "中文部" in names and "The Crossing" in names
        assert response.context["organization_direct_meet"] == 8
        body = response.content.decode()
        assert 'id="directory-divisions"' in body
        assert "js/bundles/directory_print_configuration.bundle.js" in body
        assert 'data-can-print="true"' in body

    def test_without_a_directory_meet_the_page_is_told_not_to_offer_printing(self, golden, login):
        client = login("golden_data_organizer")
        response = client.get("/persons/directory_print_configuration/")
        organization = response.wsgi_request.user.organization
        del organization.infos["settings"]["default_directory_meet"]
        organization.save()

        response = client.get("/persons/directory_print_configuration/")

        assert response.status_code == 200
        assert 'data-can-print="false"' in response.content.decode()
