"""
Who can read or change what: across organizations, and between the members of one.

Every test acts as somebody signed in against records which are not theirs. The other organization is the seed's
"heaven", given an attendee, a family, a gathering... of its own by the `heaven` fixture.
"""
import base64
import json
from datetime import timedelta
from io import BytesIO, StringIO
from types import SimpleNamespace
from unittest.mock import patch

import pytest
import requests
from address.models import Address
from allauth.mfa.totp.internal import auth as totp_auth
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.db.models import Prefetch
from django.urls import reverse
from PIL import Image
from rest_framework.exceptions import ValidationError
from schedule.models import Calendar, CalendarRelation

from attendees.occasions.models import Assembly, Attendance, Character, Gathering, Meet, MessageTemplate, Team
from attendees.occasions.serializers.attendance_etc_serializer import AttendanceEtcSerializer
from attendees.occasions.tasks import batch_create_gatherings, mail_result
from attendees.persons.models import (
    Attendee,
    Attending,
    AttendingMeet,
    Category,
    Folk,
    FolkAttendee,
    Past,
    Registration,
    Relation,
    Utility,
)
from attendees.persons.services import FolkService
from attendees.tests.e2e.helpers import CONGREGATION_SLUG, target, window
from attendees.tests.golden.constants import AssemblySlugs, MeetSlugs
from attendees.users.models import Menu, MenuAuthGroup, User
from attendees.users.models.user import allow_coworker
from attendees.whereabouts.models import Division, Organization, Place
from attendees.whereabouts.services.coordinates_service import CoordinatesService

pytestmark = pytest.mark.django_db

ATTENDANCES = "/occasions/api/organization_meet_character_attendances/"
GATHERINGS = "/occasions/api/organization_team_gatherings/"
ATTENDINGMEETS = "/persons/api/organization_meet_character_attendingmeets/"
ATTENDEE = "/persons/api/datagrid_data_attendee/"
FAMILY = 0
CREATED = (200, 201)


@pytest.fixture
def heaven(golden, db):
    """Records of the other organization."""
    organization = Organization.objects.get(slug="faBd6C_heaven")
    assembly = Assembly.objects.filter(division__organization=organization).first()
    division = assembly.division
    meet = Meet.objects.filter(assembly=assembly).first()
    character = Character.objects.filter(assembly=assembly).first() or Character.objects.create(
        assembly=assembly, slug="heaven_singer", display_name="singer", type="normal"
    )
    now = Utility.now_with_timezone()
    attendee = Attendee.objects.create(first_name="Gabriel", last_name="Seraph", gender="male", division=division)
    attending = attendee.attendings.first() or Attending.objects.create(attendee=attendee)
    folk = Folk.objects.create(division=division, category_id=FAMILY, display_name="Seraph family")
    FolkAttendee.objects.create(folk=folk, attendee=attendee, role=Relation.objects.get(title="self"))
    site = {"site_type": ContentType.objects.get_for_model(Division), "site_id": str(division.pk)}
    gathering = Gathering.objects.create(
        meet=meet, display_name="heavenly choir", start=now, finish=now + timedelta(hours=1), **site
    )
    AttendingMeet.objects.create(
        attending=attending, meet=meet, character=character, category=Category.objects.get(pk=1),
        start=now - timedelta(days=1), finish=now + timedelta(days=9),
    )
    address = Address.objects.create(raw="777 Pearly Gates")
    place = Place.objects.create(
        organization=organization, address=address, display_name="gate", object_id=str(attendee.pk),
        content_type=ContentType.objects.get_for_model(Attendee),
    )
    return SimpleNamespace(
        organization=organization, division=division, assembly=assembly, meet=meet, character=character,
        attendee=attendee, attending=attending, folk=folk, gathering=gathering, address=address, place=place,
        team=Team.objects.create(meet=meet, slug="heaven_altos", display_name="altos", **site),
        attendance=Attendance.objects.create(
            gathering=gathering, attending=attending, character=character, category_id=1
        ),
        registration=Registration.objects.create(assembly=assembly, registrant=attendee),
    )


def rows(response):
    assert response.status_code == 200, response.content
    body = response.json()
    return body["data"] if isinstance(body, dict) else body


def ids(response, key="id"):
    return {str(row[key]) for row in rows(response)}


def a_gathering(slug=MeetSlugs.CHINESE_SERVICE):
    return Gathering.objects.filter(meet__slug=slug).order_by("-start").first()


def attendance_of(gathering):
    return Attendance.objects.filter(gathering=gathering).exclude(attending__attendee__first_name="Zhiming").first()


READ_ONLY = [
    "/occasions/api/coworker_organization_attendances/",  # 111
    "/occasions/api/family_organization_attendances/",  # 129
    "/occasions/api/organization_calendars/",  # 125
    "/occasions/api/organization_occurrences/",  # 128
    "/occasions/api/organization_meet_teams/",  # 116
    "/occasions/api/organization_meets/",  # 121
    "/occasions/api/user_assembly_meets/",  # 121
    "/occasions/api/user_assemblies/",  # 115, 130
    "/occasions/api/user_assembly_characters/",
    "/occasions/api/organization_characters/",
    "/persons/api/all_categories/",  # 123
    "/persons/api/all_relations/",  # 133
    "/persons/api/user_meet_attendings/",  # 134
    "/persons/api/organization_meet_character_attendings_for_attendingmeet/",  # 124
    "/persons/api/organization_meet_character_attendings_for_attendance/",
    "/persons/api/related_attendees/",
    "/whereabouts/api/all_addresses/",  # 117
    "/whereabouts/api/user_divisions/",  # 114
    *(  # 103, 106, 108, 126, 102, 118
        f"/{path}/"
        for app, names in {
            "occasions": ("attendances", "characters", "teams", "gatherings"),
            "persons": ("attendees", "attendings"),
        }.items()
        for name in names
        for path in [f"{app}/api/cfcch_junior/{AssemblySlugs.JUNIOR_REGULAR}/assembly_meet_{name}"]
    ),
    f"/persons/api/cfcch_junior/{AssemblySlugs.JUNIOR_REGULAR}/data_attendings/",
]


class TestLookupsOnlyRead:
    """Issues 102, 103, 106, 108, 111, 114-118, 121, 123-126, 128-130, 133, 134."""

    @pytest.mark.parametrize("url", READ_ONLY)
    @pytest.mark.parametrize("method", ["post", "put", "patch", "delete"])
    def test_a_member_cannot_write_through_a_lookup(self, api_login, golden, url, method):
        client = target(api_login("golden_member"), golden.attendee("chen_zhiming"))
        response = getattr(client, method)(url if method == "post" else f"{url}1/", {}, format="json")
        assert response.status_code == 405, response.content


class TestAssembliesAreBoundToTheirDivision:
    """Issues 102, 103, 105, 106, 118, 126."""

    @pytest.mark.parametrize(
        "path", ["occasions/api/{}/assembly_meet_gatherings", "occasions/api/{}/assembly_meet_attendances",
                 "occasions/api/{}/assembly_meet_characters", "occasions/api/{}/assembly_meet_teams",
                 "persons/api/{}/assembly_meet_attendees", "persons/api/{}/assembly_meet_attendings",
                 "persons/api/{}/data_attendings"],
    )
    def test_an_assembly_of_another_organization_is_refused(self, api_login, golden, heaven, path):
        client = api_login("golden_data_organizer")
        own_division = client.user.attendee.division.slug
        response = client.get(
            "/" + path.format(f"{own_division}/{heaven.assembly.slug}") + "/",
            {"meets[]": heaven.meet.slug, "characters[]": heaven.character.slug, **window()},
        )
        assert response.status_code == 403, response.content

    @pytest.mark.parametrize("kind", ["attendees", "attendings"])
    def test_a_member_does_not_read_contacts_of_a_division(self, api_login, golden, kind):
        assembly = Assembly.objects.get(slug=AssemblySlugs.CONGREGATION_DATA)
        client = api_login("golden_member")
        query = {"meets[]": MeetSlugs.CHINESE_SERVICE, "characters[]": CONGREGATION_SLUG}
        url = f"/persons/api/{assembly.division.slug}/{assembly.slug}/assembly_meet_{kind}/"
        response = client.get(url, query)
        found = {str(row["id"] if kind == "attendees" else row["attendee"]["id"]) for row in rows(response)}
        assert found <= {str(pk) for pk in client.user.attendee.scheduling_attendees().values_list("pk", flat=True)}

    def test_the_page_lists_no_meets_of_another_organization(self, login, golden, heaven):
        client = login("golden_superuser")
        division = Assembly.objects.get(slug=AssemblySlugs.JUNIOR_REGULAR).division
        response = client.get(f"/occasions/{division.slug}/{heaven.assembly.slug}/datagrid_assembly_all_attendances/")
        assert heaven.meet.display_name not in response.content.decode()


class TestForeignKeysStayInTheOrganization:
    """Issues 109, 112, 113, 119, 137, 138, 140 and the forms which share their serializers."""

    def test_109_a_family_is_not_created_in_or_with_another_organization(self, api_login, golden, heaven):
        joshua = golden.attendee("chen_joshua")
        client = target(api_login("golden_data_organizer"), joshua)
        url = "/persons/api/attendee_families/"
        form = {"category": FAMILY, "display_name": "new family", "division": joshua.division_id}
        assert client.post(url, {**form, "division": heaven.division.pk}, format="json").status_code == 400
        assert client.post(url, {**form, "attendees": [str(heaven.attendee.pk)]}, format="json").status_code == 400
        assert client.post(url, {**form, "id": str(heaven.folk.pk)}, format="json").status_code == 400
        heaven.folk.refresh_from_db()
        assert heaven.folk.display_name == "Seraph family"

        response = client.post(url, {**form, "attendees": [str(joshua.pk)]}, format="json")
        assert response.status_code == 201, response.content
        assert FolkAttendee.objects.get(folk=response.json()["id"]).role.title == "unspecified"

    def test_a_family_member_is_not_added_from_another_organization(self, api_login, golden, heaven):
        joshua = golden.attendee("chen_joshua")
        client = target(api_login("golden_data_organizer"), joshua)
        url, role = "/persons/api/datagrid_data_familyattendees/", Relation.objects.get(title="self").pk
        for pair in ((joshua.folks.first().pk, heaven.attendee.pk), (heaven.folk.pk, joshua.pk)):
            response = client.post(url, {"folk": {"id": str(pair[0])}, "attendee": str(pair[1]), "role": role}, format="json")
            assert response.status_code == 400, response.content

    def test_112_a_registration_is_not_of_another_organization(self, api_login, golden, heaven):
        client = target(api_login("golden_data_organizer"), golden.attendee("chen_joshua"))
        url = "/persons/api/all_registrations/"
        response = client.post(url, {"assembly": heaven.assembly.pk, "registrant": str(heaven.attendee.pk)}, format="json")
        assert response.status_code == 400
        assert set(response.json()) == {"assembly", "registrant"}
        assert client.get(f"{url}{heaven.registration.pk}/").status_code == 404
        assert client.delete(f"{url}{heaven.registration.pk}/").status_code == 404

        nested = {"attendee": str(golden.attendee("chen_joshua").pk),
                  "registration": {"assembly": heaven.assembly.pk, "registrant": str(heaven.attendee.pk)}}
        assert client.post("/persons/api/attendee_attendings/", nested, format="json").status_code == 400

    def test_a_member_does_not_reach_registrations_of_others(self, api_login, golden):
        other = golden.attendee("wong_wilson")
        registration = Registration.objects.filter(registrant=other).first() or Registration.objects.create(
            registrant=other, assembly=Assembly.objects.get(slug=AssemblySlugs.CHINESE_FELLOWSHIP)
        )
        client = api_login("golden_member")
        url = "/persons/api/all_registrations/"
        assert client.get(f"{url}{registration.pk}/").status_code == 404
        response = client.post(url, {"assembly": registration.assembly_id, "registrant": str(other.pk)}, format="json")
        assert response.status_code in (400, 403)

    def test_113_an_attendee_is_not_moved_to_another_organization(self, api_login, golden, heaven):
        joshua = golden.attendee("chen_joshua")
        client = target(api_login("golden_data_organizer"), joshua)
        response = client.patch(f"{ATTENDEE}{joshua.pk}/", {"division": heaven.division.pk}, format="json")
        assert response.status_code == 400
        assert set(response.json()) == {"division"}

    def test_119_an_attendance_of_another_organization_is_not_rewritten(self, api_login, golden, heaven):
        gathering = a_gathering()
        client = api_login("golden_data_organizer")
        own = attendance_of(gathering)
        form = {"gathering": gathering.pk, "attending": own.attending_id, "character": own.character_id, "category": 1}
        assert client.post(ATTENDANCES, {**form, "id": heaven.attendance.pk}, format="json").status_code == 400
        for foreign in ({"gathering": heaven.gathering.pk}, {"attending": heaven.attending.pk},
                        {"gathering": None, "meet": heaven.meet.slug, "gathering_start": gathering.start.isoformat()},
                        {"team": heaven.team.pk}):
            assert client.post(ATTENDANCES, {**form, **foreign}, format="json").status_code == 400, foreign
        heaven.attendance.refresh_from_db()
        assert heaven.attendance.gathering == heaven.gathering

    def test_138_a_gathering_is_not_created_for_another_organization(self, api_login, golden, heaven):
        client = api_login("golden_data_organizer")
        own = a_gathering()
        form = {"display_name": "x", "start": "2027-02-03T10:00:00Z", "finish": "2027-02-03T11:00:00Z",
                "site_type": own.site_type_id, "site_id": own.site_id, "infos": {}}
        assert client.post(GATHERINGS, {**form, "meet": heaven.meet.pk}, format="json").status_code == 400
        assert client.patch(f"{GATHERINGS}{own.pk}/", {"meet": heaven.meet.pk}, format="json").status_code == 400
        assert client.post(GATHERINGS, {**form, "meet": own.meet_id}, format="json").status_code == 201

    def test_an_enrollment_is_not_into_another_organization(self, api_login, golden, heaven):
        joshua = golden.attendee("chen_joshua")
        own = AttendingMeet.objects.filter(attending__attendee=joshua).first()
        client = target(api_login("golden_data_organizer"), joshua)
        for url in (ATTENDINGMEETS, "/persons/api/datagrid_data_attendingmeet/"):
            for foreign in ({"meet": heaven.meet.pk}, {"attending": heaven.attending.pk}):
                response = client.patch(f"{url}{own.pk}/", foreign, format="json")
                assert response.status_code == 400, (url, foreign, response.content)

    @pytest.mark.parametrize("header", ["HTTP_X_ADD_FOLK", "HTTP_X_JOIN_GATHERING"])
    def test_140_a_new_attendee_joins_nothing_of_another_organization(self, api_login, golden, heaven, header):
        client = target(api_login("golden_data_organizer"), golden.attendee("chen_joshua"))
        headers = {"HTTP_X_ADD_FOLK": str(heaven.folk.pk)} if header == "HTTP_X_ADD_FOLK" else {
            header: str(heaven.gathering.pk)}
        response = client.post(
            ATTENDEE,
            {"first_name": "Intruder", "last_name": "X", "gender": "MALE", "infos": {"names": {}, "fixed": {}},
             "division": golden.attendee("chen_joshua").division_id},
            format="json", HTTP_X_FOLK_ROLE=str(Relation.objects.get(title="self").pk), **headers,
        )
        assert response.status_code == 404, response.content
        assert not Attendee.objects.filter(first_name="Intruder").exists()
        assert heaven.folk.attendees.count() == 1

    def test_137_onboarding_does_not_join_a_family_of_another_organization(self, api_login, golden, heaven):
        client = api_login("golden_data_organizer")
        response = client.post(
            "/persons/api/fast_onboard_attendee/",
            {
                "meet_slug": MeetSlugs.CHINESE_SERVICE,
                "attendees_data": [{"first_name": "Newly", "last_name": "Come", "gender": "MALE"}],
                "companions": [{"first_name": "Wife", "last_name": "Come", "gender": "female", "relationship": "spouse"}],
                "target_folk_id": str(heaven.folk.pk),
            },
            format="json",
        )
        assert response.status_code in CREATED, response.content
        assert heaven.folk.attendees.count() == 1


class TestMembersActOnlyForThemselves:
    """Issues 119, 122, 124, 127, 129, 134, 135, 136: the same organization, without the role."""

    def test_122_a_member_does_not_read_the_attendees(self, api_login, golden):
        stranger = golden.attendee("wong_wilson")
        client = target(api_login("golden_member"), golden.attendee("chen_zhiming"))
        assert client.get(f"{ATTENDEE}{stranger.pk}/").status_code == 404
        assert str(stranger.pk) not in ids(client.get(ATTENDEE, {"take": 1000}))
        assert client.get(f"{ATTENDEE}{golden.attendee('chen_zhiming').pk}/").status_code == 200

    def test_122_a_member_does_not_edit_through_the_header_of_somebody_else(self, api_login, golden):
        stranger = golden.attendee("wong_wilson")
        client = target(api_login("golden_member"), golden.attendee("chen_zhiming"))
        assert client.patch(f"{ATTENDEE}{stranger.pk}/", {"last_name": "Hacked"}, format="json").status_code == 404
        assert client.delete(f"{ATTENDEE}{stranger.pk}/").status_code == 404
        form = {"first_name": "Ghost", "last_name": "X", "gender": "MALE", "infos": {"names": {}, "fixed": {}},
                "division": stranger.division_id}
        assert client.post(ATTENDEE, form, format="json").status_code == 403

    def test_a_member_does_not_list_everyone_as_related(self, api_login, golden):
        client = target(api_login("golden_member"), golden.attendee("chen_zhiming"))
        related = ids(client.get("/persons/api/related_attendees/", {"take": 1000}))
        assert related
        assert str(golden.attendee("wong_wilson").pk) not in related

    @pytest.mark.parametrize("url", ["/persons/api/related_attendees/", "/persons/api/datagrid_data_attendees/"])
    def test_an_or_filter_does_not_reach_other_organizations(self, api_login, golden, heaven, url):
        client = target(api_login("golden_data_organizer"), golden.attendee("chen_joshua"))
        query = '[["first_name","contains","Gabriel"],"or",["first_name","contains","Seraph"]]'
        found = ids(client.get(url, {"take": 1000, "meets": "[]", "filter": query}))
        assert str(heaven.attendee.pk) not in found

    def test_119_a_member_does_not_change_attendances(self, api_login, golden):
        gathering = a_gathering()
        row = attendance_of(gathering)
        client = api_login("golden_member")
        form = {"gathering": gathering.pk, "attending": row.attending_id, "character": row.character_id, "category": 1}
        assert client.post(ATTENDANCES, form, format="json").status_code == 403
        own = Attendance.objects.filter(attending__attendee=client.user.attendee).first()
        assert client.patch(f"{ATTENDANCES}{own.pk}/", {"category": 1}, format="json").status_code == 403
        assert client.delete(f"{ATTENDANCES}{own.pk}/").status_code == 403

    def test_a_member_does_not_change_gatherings(self, api_login, golden):
        client = api_login("golden_member")
        own = Attendance.objects.filter(attending__attendee=client.user.attendee).first().gathering
        assert client.patch(f"{GATHERINGS}{own.pk}/", {"display_name": "x"}, format="json").status_code == 403
        assert client.delete(f"{GATHERINGS}{own.pk}/").status_code == 403

    def test_a_member_does_not_enroll_others(self, api_login, golden):
        row = AttendingMeet.objects.filter(attending__attendee=golden.attendee("wong_wilson")).first()
        client = target(api_login("golden_member"), golden.attendee("chen_zhiming"))
        form = {"attending": row.attending_id, "meet": row.meet_id, "character": row.character_id,
                "category": row.category_id, "start": "2026-01-01T00:00:00Z", "finish": "2027-01-01T00:00:00Z"}
        for url in (ATTENDINGMEETS, "/persons/api/datagrid_data_attendingmeet/"):
            assert client.post(url, form, format="json").status_code == 403, url

    def test_127_the_attendee_page_saves_nothing(self, login, golden):
        client = login("golden_data_organizer")
        before = Attendee.objects.count()
        joshua = golden.attendee("chen_joshua")
        response = client.post(
            f"/persons/attendee/{joshua.pk}",
            {"gender": "MALE", "first_name": "Posted", "division": joshua.division_id, "infos": "{}"},
        )
        assert response.status_code == 405
        assert Attendee.objects.count() == before

    def test_134_attending_together_does_not_show_profiles(self, api_login, golden):
        client = api_login("golden_member")
        response = client.get("/persons/api/user_meet_attendings/", {"meets[]": MeetSlugs.CHINESE_SERVICE, "take": 1000})
        seen = {str(row["attendee"]["id"]) for row in rows(response)}
        assert seen <= {str(pk) for pk in client.user.attendee.scheduling_attendees().values_list("pk", flat=True)}

    def test_135_onboarding_needs_the_rosters_page(self, api_login, golden):
        client = api_login("golden_member")
        form = {"meet_slug": MeetSlugs.CHINESE_SERVICE,
                "attendees_data": [{"first_name": "Newly", "last_name": "Come", "gender": "MALE"}]}
        assert client.post("/persons/api/fast_onboard_attendee/", form, format="json").status_code == 403
        assert not Attendee.objects.filter(first_name="Newly").exists()

    def test_write_access_is_of_a_group_of_the_user(self, golden):
        from attendees.users.authorization.access import can_write_on_pages

        assert MenuAuthGroup.objects.filter(menu__url_name="attendances_list_view", write=True).exists()
        assert can_write_on_pages(golden.user("golden_data_organizer"), ["attendances_list_view"])
        assert not can_write_on_pages(golden.user("golden_member"), ["attendances_list_view"])


class TestHistoryIsPerMeet:
    """Issues 119 and 136: seeing everyone's history needs the meet to name one of the user's groups."""

    @pytest.fixture
    def reader(self, token_client, golden):
        """A token user with the grants of the Tally integration: history of one meet, and no page to write on."""
        client = token_client("golden_unaffiliated")
        group = Group.objects.create(name="tally_like")
        client.user.groups.add(group)
        organization = client.user.organization
        for key in ("groups_see_all_meets_attendees", "counselor"):
            organization.infos[key] = [*organization.infos[key], group.name]
        organization.save()
        readable = Meet.objects.get(slug=MeetSlugs.THE_ROCK)
        readable.infos["allowed_groups"] = [*readable.infos["allowed_groups"], group.name]
        readable.save()
        return client

    @pytest.mark.parametrize("url", [ATTENDANCES, GATHERINGS])
    def test_136_only_the_granted_meet_is_read(self, reader, url):
        meets = {"meets[]": MeetSlugs.THE_ROCK, "take": 5, **window()}
        others = {**meets, "meets[]": MeetSlugs.CHINESE_SERVICE}
        assert rows(reader.get(url, meets))
        assert not rows(reader.get(url, others))
        assert not rows(reader.get(url, {**others, "group": '[{"selector":"start","desc":false}]'}))
        one = a_gathering() if url == GATHERINGS else attendance_of(a_gathering())
        assert reader.get(f"{url}{one.pk}/").status_code == 404

    def test_136_nor_on_the_roster(self, reader):
        reader.force_login(reader.user)  # the roster redirects tokens to the login page
        url = "/occasions/api/organization_meet_rosters/"
        assert reader.get(url, {"meets[]": MeetSlugs.THE_ROCK, **window()}).json()["totalCount"]
        other = reader.get(url, {"meets[]": MeetSlugs.CHINESE_SERVICE, **window()}).json()
        assert (other["totalCount"], other["columns"]) == (0, [])

    def test_136_nor_in_the_statistics(self, reader):
        url = "/occasions/api/organization_meet_character_attendance_stats/"
        query = {"categories[]": [1, 9], "take": 5, **window()}
        reader.force_login(reader.user)
        assert rows(reader.get(url, {**query, "meets[]": MeetSlugs.THE_ROCK}))
        assert not rows(reader.get(url, {**query, "meets[]": MeetSlugs.CHINESE_SERVICE}))

    def test_119_nothing_is_written(self, reader):
        row = attendance_of(a_gathering(MeetSlugs.THE_ROCK))
        form = {"gathering": row.gathering_id, "attending": row.attending_id, "character": row.character_id, "category": 1}
        assert reader.post(ATTENDANCES, form, format="json").status_code == 403
        assert reader.patch(f"{ATTENDANCES}{row.pk}/", {"category": 1}, format="json").status_code == 403
        assert reader.delete(f"{ATTENDANCES}{row.pk}/").status_code == 403
        assert reader.delete(f"{GATHERINGS}{row.gathering_id}/").status_code == 403
        assert reader.patch(f"/occasions/api/organization_meets/{row.gathering.meet_id}/", {}, format="json").status_code == 405


class TestSelectorsOfTheClient:
    """Issue 120."""

    @pytest.mark.parametrize("url, path", [
        (ATTENDANCES, "attending__attendee__user__password"),
        (GATHERINGS, "attendings__attendee__user__password"),
        (ATTENDINGMEETS, "attending__attendee__user__password"),
        (ATTENDANCES, "attending__attendee__infos"),
    ])
    def test_grouping_does_not_return_other_columns(self, api_login, golden, url, path):
        client = api_login("golden_member")
        response = client.get(url, {
            "meets[]": MeetSlugs.CHINESE_SERVICE, "characters[]": CONGREGATION_SLUG, **window(),
            "group": f'[{{"selector":"{path}","desc":false,"isExpanded":false}}]',
        })
        assert response.status_code == 400, response.content

    @pytest.mark.parametrize("url", [ATTENDANCES, ATTENDINGMEETS])
    def test_groups_only_count_what_the_member_sees(self, api_login, golden, url):
        client = api_login("golden_member")
        query = {"meets[]": MeetSlugs.CHINESE_SERVICE, "characters[]": CONGREGATION_SLUG, **window()}
        listed = client.get(url, {**query, "take": 1000}).json()["totalCount"]
        grouped = client.get(url, {**query, "group": '[{"selector":"character","desc":false,"isExpanded":false}]'})
        assert grouped.json()["totalCount"] == listed

    @pytest.mark.parametrize("url, path", [
        (ATTENDANCES, "attending.attendee.user.password"),
        (GATHERINGS, "attendings.attendee.user.password"),
        (ATTENDINGMEETS, "attending.attendee.user.password"),
        ("/persons/api/datagrid_data_attendees/", "user.password"),
    ])
    def test_sorting_does_not_go_through_accounts(self, api_login, golden, url, path):
        response = api_login("golden_data_organizer").get(url, {
            "meets[]": MeetSlugs.CHINESE_SERVICE, "characters[]": CONGREGATION_SLUG, **window(),
            "sort": f'[{{"selector":"{path}","desc":false}}]',
        })
        assert response.status_code == 400, response.content

    def test_filtering_does_not_go_through_accounts(self, api_login, golden):
        response = api_login("golden_data_organizer").get(
            "/persons/api/datagrid_data_attendees/",
            {"meets": "[]", "filter": '["user__password","startswith","pbkdf2"]'},
        )
        assert response.status_code == 400, response.content


class TestSharedRecordsByOrganization:
    """Issues 107, 110, 117."""

    def test_107_a_shared_acronym_does_not_share_calendars(self, api_login, golden, heaven):
        acronym = golden.user("golden_member").organization.infos["acronym"]
        calendar = Calendar.objects.create(name="Heaven rooms", slug=f"{acronym.lower()}2_heaven")
        CalendarRelation.objects.create(
            calendar=calendar, distinction="source", object_id=heaven.organization.pk,
            content_type=ContentType.objects.get_for_model(Organization),
        )
        client = api_login("golden_member")
        listed = ids(client.get("/occasions/api/organization_calendars/", {"distinction": "source", "take": 100}))
        assert listed and str(calendar.pk) not in listed
        assert client.get(f"/occasions/api/organization_calendars/{calendar.pk}/", {"distinction": "source"}).status_code == 404

    @pytest.mark.parametrize("username, allowed", [
        ("golden_data_organizer", False), ("golden_member", False), ("golden_outsider", False), ("golden_superuser", True),
    ])
    def test_110_a_photo_of_another_organization_is_not_served(self, golden, heaven, username, allowed):
        Attendee.objects.filter(pk=heaven.attendee.pk).update(photo="attendee_portrait/gabriel.jpg")
        request = SimpleNamespace(user=golden.user(username))
        private_file = SimpleNamespace(request=request, relative_name="attendee_portrait/gabriel.jpg")
        assert bool(allow_coworker(private_file)) is allowed

    def test_110_an_own_photo_is_served(self, golden):
        joshua = golden.attendee("chen_joshua")
        Attendee.objects.filter(pk=joshua.pk).update(photo="attendee_portrait/joshua.jpg")
        request = SimpleNamespace(user=golden.user("golden_data_organizer"))
        assert allow_coworker(SimpleNamespace(request=request, relative_name="attendee_portrait/joshua.jpg"))

    def test_117_addresses_of_another_organization_are_neither_read_nor_edited(self, api_login, golden, heaven):
        client = target(api_login("golden_data_organizer"), golden.attendee("chen_joshua"))
        url = "/whereabouts/api/all_addresses/"
        assert not rows(client.get(url, {"id": heaven.address.pk}))
        assert not rows(client.get(url, {"searchValue": "Pearly"}))
        assert client.get(url, {"take": 5}).json()["totalCount"] > 100

        place = Place.objects.filter(organization=client.user.organization, address__isnull=False).first()
        client.patch(
            f"/whereabouts/api/datagrid_data_place/{place.pk}/",
            {"address": {"id": heaven.address.pk, "raw": "1 Hacked Rd"}}, format="json",
        )
        heaven.address.refresh_from_db()
        place.refresh_from_db()
        assert heaven.address.raw == "777 Pearly Gates"
        assert place.address_id != heaven.address.pk

    def test_117_a_member_does_not_read_home_addresses_of_others(self, api_login, golden):
        place = Place.objects.filter(
            content_type=ContentType.objects.get_for_model(Attendee), address__isnull=False,
        ).exclude(object_id=str(golden.attendee("chen_zhiming").pk)).first() or Place.objects.create(
            organization=golden.user("golden_member").organization, address=Address.objects.create(raw="5 Private Ln"),
            content_type=ContentType.objects.get_for_model(Attendee), object_id=str(golden.attendee("wong_wilson").pk),
        )
        assert not rows(api_login("golden_member").get("/whereabouts/api/all_addresses/", {"id": place.address_id}))

    def test_a_place_is_not_geocoded_for_another_organization(self, api_login, golden, heaven):
        response = api_login("golden_data_organizer").post(f"/whereabouts/api/update_spatial_for/{heaven.place.pk}/")
        assert response.status_code == 404


class TestServices:
    """Issues 104, 131, 132, 139."""

    def test_104_a_roster_only_has_meets_of_the_organization(self, golden, heaven):
        from attendees.occasions.services import RosterService

        now = Utility.now_with_timezone()
        meet = Meet.objects.get(slug=MeetSlugs.CHINESE_SERVICE)
        _, found, total = RosterService.get_roster_data(
            organization=meet.assembly.division.organization, meet_slugs=[heaven.meet.slug],
            start=now - timedelta(days=2), finish=now + timedelta(days=2), skip=0, take=10,
        )
        assert (list(found), total) == ([], 0)

    @pytest.mark.parametrize("ending", [{"is_removed": True}, {"finish": "2020-01-01"}])
    def test_131_a_family_left_is_not_searched(self, api_login, golden, ending):
        wilson, member = golden.attendee("wong_wilson"), golden.attendee("chen_zhiming")
        folk = Folk.objects.create(division=member.division, category_id=FAMILY, display_name="former home")
        role = Relation.objects.get(title="self")
        FolkAttendee.objects.create(folk=folk, attendee=wilson, role=role)
        own = FolkAttendee.objects.create(folk=folk, attendee=member, role=role)
        client = api_login("golden_member")

        def found():
            query = {"meet_slug": MeetSlugs.CHINESE_SERVICE, "q": wilson.last_name}
            return str(wilson.pk) in ids(client.get("/persons/api/search_attendees_for_roster/", query))

        assert found()
        FolkAttendee.objects.filter(pk=own.pk).update(**ending)
        assert not found()

    def test_132_a_task_bound_to_an_organization_leaves_others_alone(self, golden, heaven):
        before = Gathering.objects.count()
        result = batch_create_gatherings([{
            "meet_name": "x", "meet_slug": heaven.meet.slug, "organization_slug": "d7c8Fd_cfcc_hayward",
            "months_adding": 1, "recipients": ["somebody@example.com"],
        }])
        assert result["success"] is False
        assert "cannot be found" in result["explain"]
        assert Gathering.objects.count() == before

    def test_132_only_superusers_schedule_tasks(self, golden, rf):
        from django.contrib import admin
        from django.contrib.auth.models import Permission
        from django_celery_beat.models import PeriodicTask

        task_admin = admin.site._registry[PeriodicTask]
        staff = golden.user("golden_data_organizer")
        staff.is_staff = True
        staff.save()
        staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="django_celery_beat"))
        request = rf.get("/")
        for user, allowed in ((type(staff).objects.get(pk=staff.pk), False), (golden.user("golden_superuser"), True)):
            request.user = user
            assert task_admin.has_add_permission(request) is allowed
            assert task_admin.has_change_permission(request) is allowed

    @pytest.mark.parametrize("report", ["families_in_participations", "folk_addresses_in_participations"])
    def test_139_a_directory_has_nobody_of_another_organization(self, golden, heaven, report):
        """Somebody of another organization enrolled, and in a family here, by data from before the checks."""
        meet = Meet.objects.get(slug=MeetSlugs.MEMBER)
        now = Utility.now_with_timezone()
        AttendingMeet.objects.create(
            attending=heaven.attending, meet=meet, character=meet.major_character, category=Category.objects.get(pk=1),
            start=now - timedelta(days=1), finish=now + timedelta(days=99),
        )
        folk = Folk.objects.create(
            division=golden.attendee("chen_joshua").division, category_id=FAMILY, display_name="mixed"
        )
        FolkAttendee.objects.create(folk=folk, attendee=heaven.attendee, role=Relation.objects.get(title="self"))
        families = getattr(FolkService, report)(
            meet.slug, meet.assembly.division.organization, True,
            [heaven.division.slug, *Division.objects.values_list("slug", flat=True)],
        )
        assert "Gabriel" not in str(list(families))


def an_image(color):
    content = BytesIO()
    Image.new("RGB", (8, 8), color).save(content, "JPEG")
    return "data:image/jpeg;base64," + base64.b64encode(content.getvalue()).decode()


class TestDenialsAnswerAtOnce:
    """Issues 155, 156, 158, 160, 162: a sleeping request holds the only worker."""

    @pytest.mark.parametrize("url", [
        "/occasions/api/nowhere/nothing/assembly_meet_attendances/",
        "/occasions/api/nowhere/nothing/assembly_meet_gatherings/",
        "/occasions/api/nowhere/nothing/assembly_meet_characters/",
        "/occasions/api/organization_occurrences/?calendar=999999&start=2026-01-01&end=2026-02-01",
        "/persons/api/attendee_families/",
        "/persons/directory_report/",
    ])
    def test_nothing_sleeps(self, api_login, golden, monkeypatch, url):
        naps = []
        monkeypatch.setattr("time.sleep", naps.append)
        client = target(api_login("golden_member"), golden.attendee("wong_wilson"))
        client.raise_request_exception = False
        client.get(url)
        assert not naps


class TestSecondBatch:
    def test_146_a_place_of_somebody_else_is_not_reached_with_the_own_header(self, api_login, golden):
        wilson, attendee_type = golden.attendee("wong_wilson"), ContentType.objects.get_for_model(Attendee)
        client = api_login("golden_member")
        target(client, client.user.attendee)
        place, own = (
            Place.objects.create(
                organization=client.user.organization, address=Address.objects.create(raw=f"{owner.pk} Private Ln"),
                content_type=attendee_type, object_id=str(owner.pk), display_name="home",
            ) for owner in (wilson, client.user.attendee)
        )
        url = f"/whereabouts/api/datagrid_data_place/{place.pk}/"
        assert "Private" not in client.get(url).content.decode()
        assert client.patch(url, {"display_name": "mine"}, format="json").status_code == 404
        assert client.delete(url).status_code == 404
        assert "Private" in client.get(f"/whereabouts/api/datagrid_data_place/{own.pk}/").content.decode()

    def test_150_a_member_joins_no_other_family_and_adds_no_stranger(self, api_login, golden):
        client = api_login("golden_member")
        me, wilson = client.user.attendee, golden.attendee("wong_wilson")
        target(client, me)
        role = Relation.objects.get(title="self")
        theirs = Folk.objects.create(division=wilson.division, category_id=FAMILY, display_name="Wong")
        FolkAttendee.objects.create(folk=theirs, attendee=wilson, role=role)
        mine = Folk.objects.create(division=me.division, category_id=FAMILY, display_name="mine")
        own = FolkAttendee.objects.create(folk=mine, attendee=me, role=role)
        url = "/persons/api/datagrid_data_familyattendees/"
        for folk, attendee in ((theirs, me), (mine, wilson), (theirs, wilson)):
            data = {"folk": str(folk.pk), "attendee": str(attendee.pk), "role": role.pk}
            assert client.post(url, data, format="json").status_code == 400
        assert client.patch(f"{url}{own.pk}/", {"folk": str(theirs.pk)}, format="json").status_code == 400
        assert client.patch(f"{url}{own.pk}/", {"attendee": str(wilson.pk)}, format="json").status_code == 400
        assert client.patch(f"{url}{own.pk}/", {"display_order": 3}, format="json").status_code == 200
        families = client.post(
            "/persons/api/attendee_families/",
            {"display_name": "x", "category": FAMILY, "division": me.division_id, "attendees": [str(wilson.pk)]},
            format="json",
        )
        assert families.status_code == 400

    @pytest.fixture
    def past_editor(self, api_login, golden):
        client = target(api_login("golden_data_organizer"), golden.attendee("wong_wilson"))
        menu = Menu.objects.filter(organization=client.user.organization, category="API")
        menu.get_or_create(
            url_name="api_categorized_pasts_view_set_note",
            defaults={"organization": client.user.organization, "category": "API", "display_name": "notes"},
        )
        note, _ = menu.get_or_create(
            url_name="api_categorized_pasts_view_set_note", organization=client.user.organization, category="API",
        )
        group = client.user.groups.first()
        MenuAuthGroup.objects.get_or_create(menu=note, auth_group=group, defaults={"read": True, "write": True})
        client.column, _ = Menu.objects.get_or_create(
            url_name="api_attendee_folkattendee_secret_column", organization=client.user.organization, category="API",
            defaults={"display_name": "secret"},
        )
        MenuAuthGroup.objects.filter(menu=client.column).delete()
        client.group = group
        return client

    def test_151_the_secret_audience_needs_the_secret_column(self, past_editor, golden):
        wilson, me = golden.attendee("wong_wilson"), past_editor.user.attendee_uuid_str()
        category = Category.objects.filter(type="note").first()
        past = Past.objects.create(
            subject=wilson, category=category, display_name="n", organization=past_editor.user.organization,
            infos={"show_secret": {me: True}, "comment": "a"},
        )
        url = f"/persons/api/categorized_pasts/{past.pk}/?category__type=note"
        intruder = {"show_secret": {me: True, str(golden.attendee("chen_joshua").pk): True}}
        assert past_editor.patch(url, {"infos": intruder}, format="json").status_code == 400
        assert past_editor.patch(url, {"infos": {"show_secret": {}}}, format="json").status_code == 400
        assert past_editor.patch(url, {"infos": {"comment": "b"}}, format="json").status_code == 200
        past.refresh_from_db()
        assert past.infos == {"show_secret": {me: True}, "comment": "b"}

        MenuAuthGroup.objects.create(menu=past_editor.column, auth_group=past_editor.group, read=True, write=True)
        assert past_editor.patch(url, {"infos": intruder}, format="json").status_code == 200

    def test_152_the_grid_has_no_participations_of_hidden_meets(self, api_login, golden):
        client = api_login("golden_data_organizer")
        url = "/persons/api/datagrid_data_attendees/"

        def slugs():
            found = rows(client.get(url, {"take": 1000, "meets": "[]"}))
            return {am["meet_slug"] for row in found for am in row["attendingmeets"]}

        assert {MeetSlugs.THE_ROCK, MeetSlugs.CHINESE_SERVICE} <= slugs()
        meet = Meet.objects.get(slug=MeetSlugs.THE_ROCK)
        meet.infos["allowed_groups"] = ["somebody_else"]
        meet.save()
        assert MeetSlugs.THE_ROCK not in slugs()
        assert MeetSlugs.CHINESE_SERVICE in slugs()

    def test_152_nor_of_meets_not_shown_to_members(self, api_login, golden):
        client = api_login("golden_member")
        group = client.user.groups.first()
        meet = Meet.objects.get(slug=MeetSlugs.CHINESE_SERVICE)
        attending = client.user.attendee.attendings.first() or Attending.objects.create(attendee=client.user.attendee)
        now = Utility.now_with_timezone()
        AttendingMeet.objects.create(
            attending=attending, meet=meet, character=meet.major_character, category_id=1,
            start=now - timedelta(days=1), finish=now + timedelta(days=9),
        )
        for shown in (True, False):
            meet.infos["allowed_groups"], meet.shown_audience = [group.name], shown
            meet.save()
            found = rows(client.get("/persons/api/datagrid_data_attendees/", {"take": 10, "meets": "[]"}))
            assert (meet.slug in {am["meet_slug"] for row in found for am in row["attendingmeets"]}) is shown

    @pytest.fixture
    def signing(self, golden, settings, tmp_path, monkeypatch):
        attendance = attendance_of(a_gathering())
        storage = Attendance._meta.get_field("file").storage
        monkeypatch.setattr(storage, "location", str(tmp_path), raising=False)
        monkeypatch.setattr(storage, "base_location", str(tmp_path), raising=False)

        def sign(data):
            serializer = AttendanceEtcSerializer(attendance, data={"encoded_file": data}, partial=True)
            serializer.is_valid(raise_exception=True)
            return serializer.save()
        return sign

    def test_157_a_new_signature_replaces_the_file(self, signing, django_capture_on_commit_callbacks, monkeypatch):
        first = signing(an_image("red")).file
        name, storage = first.name, first.storage
        assert storage.exists(name)
        later = Utility.now_with_timezone() + timedelta(seconds=5)
        monkeypatch.setattr(Utility, "now_with_timezone", staticmethod(lambda *args: later))
        with django_capture_on_commit_callbacks(execute=True):
            second = signing(an_image("blue")).file
        assert second.name != name and storage.exists(second.name)
        assert not storage.exists(name)

    @pytest.mark.parametrize("data", [
        "nonsense", "data:text/html;base64,PGI+", "data:image/jpeg;base64," + "A" * 5_000_000,
    ])
    def test_157_only_images_of_a_reasonable_size(self, signing, data):
        with pytest.raises(ValidationError):
            signing(data)

    def test_159_161_the_number_of_lines_is_bounded(self):
        assert Utility.bounded_int("999999999", 2, 0, 50) == 50
        assert Utility.bounded_int("-4", 2, 0, 50) == 0
        assert Utility.bounded_int("many", 2, 0, 50) == 2
        assert Utility.bounded_int(None, 26, 1, 500) == 26

    def test_159_161_on_the_reports(self, api_login):
        client = api_login("golden_data_organizer")
        for url, sent, key in (
            ("/persons/attendingmeet_envelopes/", {"newLines": 10**9}, "newLines"),
            ("/persons/directory_report/", {"pageBreaksBeforeIndex": 10**9, "indexRowPerPage": 0}, "index_page_breaks"),
        ):
            response = client.get(url, {"meet": MeetSlugs.CHINESE_SERVICE, **sent})
            assert response.status_code == 200
            assert len(response.context[key]) == 50

    def test_165_names_are_text_in_mails(self, golden, mailoutbox):
        template = MessageTemplate.objects.create(
            organization=Organization.objects.first(), type="t",
            templates={"subject": "{meet_name}", "html_content": "<b>{meet_name}</b> {number_created}"},
        )
        mail_result({
            "message_template_id": template.pk, "recipient": "a@example.com", "number_created": 3,
            "meet_name": 'R&D\n<a href="https://evil.example">x</a>',
        })
        body = mailoutbox[0].alternatives[0][0]
        assert body.startswith("<b>R&amp;D") and "<a" not in body and body.endswith("</b> 3")
        assert "\n" not in mailoutbox[0].subject

    def test_166_onboarding_does_not_check_in_the_paused(self, api_login, golden):
        client = api_login("golden_data_organizer")
        menu, _ = Menu.objects.get_or_create(
            url_name="rosters_list_view", organization=client.user.organization, defaults={"display_name": "rosters"},
        )
        MenuAuthGroup.objects.update_or_create(
            menu=menu, auth_group=client.user.groups.first(), defaults={"read": True, "write": True},
        )
        meet = Meet.objects.get(slug=MeetSlugs.CHINESE_SERVICE)
        joined = AttendingMeet.objects.filter(meet=meet, finish__gte=Utility.now_with_timezone()).exclude(
            category_id=Attendee.PAUSED_CATEGORY).first()
        attendee = joined.attending.attendee
        form = {"meet_slug": meet.slug, "attendees_data": [{
            "attendee_id": str(attendee.pk), "first_name": "Renamed", "last_name": "x", "gender": "MALE",
        }]}
        AttendingMeet.objects.filter(pk=joined.pk).update(category_id=Attendee.PAUSED_CATEGORY)
        before = Attendance.objects.count()
        refused = client.post("/persons/api/fast_onboard_attendee/", form, format="json")
        assert refused.status_code == 400 and "paused" in refused.content.decode()
        attendee.refresh_from_db()
        assert Attendance.objects.count() == before and attendee.first_name != "Renamed"

        AttendingMeet.objects.filter(pk=joined.pk).update(category_id=Attendee.SCHEDULED_CATEGORY)
        assert client.post("/persons/api/fast_onboard_attendee/", form, format="json").status_code == 201

    @pytest.mark.parametrize("required_at", ["check_in", "check_out", None])
    def test_167_a_required_signature_is_required(self, signing, golden, required_at):
        attendance = attendance_of(a_gathering())
        meet = attendance.gathering.meet
        meet.infos["signature_required_at"] = required_at
        meet.save()
        Attendance.objects.filter(pk=attendance.pk).update(category_id=1, finish=None, file=None)

        def patch_with(**data):
            serializer = AttendanceEtcSerializer(Attendance.objects.get(pk=attendance.pk), data=data, partial=True)
            if serializer.is_valid():
                serializer.save()
                return True
            assert set(serializer.errors) == {"encoded_file"}
            return False

        arrive, leave = {"category": 9}, {"finish": Utility.now_with_timezone().isoformat()}
        assert patch_with(**arrive) is (required_at != "check_in")
        assert patch_with(**arrive, encoded_file=an_image("red"))
        assert patch_with(infos={"note": "late"})
        assert patch_with(**leave) is (required_at != "check_out")
        assert patch_with(**leave, encoded_file=an_image("blue"))
        assert patch_with(file=None) is (required_at is None)
        assert patch_with(category=1, start=None, finish=None, file=None)

    def test_170_envelopes_and_directories_skip_addresses_moved_out_of(self, golden):
        member = golden.attendee("chen_zhiming")
        folk = Folk.objects.create(division=member.division, category_id=FAMILY, display_name="Chen")
        for order, (name, finish) in enumerate((("former", "2020-01-01"), ("current", None), ("later", "2999-01-01"))):
            Place.objects.create(
                organization=member.division.organization, display_name=name, display_order=order, finish=finish,
                content_type=ContentType.objects.get_for_model(Folk), object_id=str(folk.pk),
                address=Address.objects.create(raw=name),
            )
        folk = Folk.objects.prefetch_related(Prefetch("places", queryset=FolkService.current_places())).get(pk=folk.pk)
        assert [place.display_name for place in folk.places.all()] == ["current", "later"]
        assert folk.places.first().display_name == "current"

    def test_171_names_do_not_control_the_terminal(self):
        student = {"name": "Bo\x1b[2J\nroot# \u202eok 陳", "old_grade_name": "G1", "new_grade_name": "G2"}
        result = {
            "organizations": [{"name": "o", "slug": "o", "status": "ok", "updated_count": 1, "capped_count": 0,
                               "students": [student]}],
            "total_updated": 1, "total_capped": 0, "organizations_processed": 1, "organizations_skipped": 0,
        }
        out = StringIO()
        with patch("attendees.persons.management.commands.advance_grades.advance_grades", return_value=result):
            call_command("advance_grades", verbosity=2, stdout=out)
        assert "Bo\\x1b[2J\\nroot# \\u202eok 陳: G1 -> G2" in out.getvalue()

    def test_172_173_errors_are_for_the_log(self, api_login, golden):
        client = api_login("golden_data_organizer")
        for url, action, service in (
            ("/persons/api/search_attendees_for_roster/", "get", "RosterSearchService.search_for_roster"),
            ("/persons/api/fast_onboard_attendee/", "post", "FastOnboardService.fast_onboard"),
        ):
            data = {"meet_slug": "x", "attendees_data": [{"first_name": "x"}]}
            with patch(f"attendees.persons.services.{service}", side_effect=RuntimeError("table_x at /srv/secret")):
                response = getattr(client, action)(url, data, **({"format": "json"} if action == "post" else {}))
            assert response.status_code == 500
            assert "secret" not in response.content.decode()

        onboarding = {"meet_slug": MeetSlugs.CHINESE_SERVICE, "attendees_data": [None]}
        assert client.post("/persons/api/fast_onboard_attendee/", onboarding, format="json").status_code == 400
        broken = client.get(ATTENDANCES, {"meets[]": MeetSlugs.CHINESE_SERVICE, "sort": "[{oops"})
        assert broken.status_code == 400 and "column" not in broken.content.decode()

        attending = attendance_of(a_gathering()).attending_id
        lost = client.post(ATTENDANCES, {"attending": attending, "meet": a_gathering().meet_id, "start": "soonish",
                                         "category": 1}, format="json")
        assert lost.status_code == 400 and "soonish" not in lost.content.decode()

    def test_a_refused_attendance_leaves_no_gathering(self, api_login, golden):
        client = api_login("golden_data_organizer")
        meet = Meet.objects.get(slug=MeetSlugs.CHINESE_SERVICE)
        meet.infos["signature_required_at"] = "check_in"
        meet.save()
        before = Gathering.objects.count()
        response = client.post(ATTENDANCES, {
            "attending": attendance_of(a_gathering()).attending_id, "meet": meet.pk, "start": "2031-03-02T10:00:00Z",
            "category": 9,
        }, format="json")
        assert response.status_code == 400 and "signature" in response.content.decode()
        assert Gathering.objects.count() == before

    def test_a_failed_geocoding_does_not_tell_the_api_key(self, golden, settings):
        settings.GOOGLE_MAPS_API_KEY = "top-secret-key"
        address = Address.objects.create(street_number="1", route="Main St", raw="1 Main St")
        failure = requests.ConnectionError("Max retries: /maps/api/geocode/json?address=1&key=top-secret-key")
        with patch("attendees.whereabouts.services.coordinates_service.requests.get", side_effect=failure):
            assert CoordinatesService.geocode_address(address.pk, return_details=True) == (
                False, "Request error: ConnectionError",
            )



    def test_174_pages_have_a_content_security_policy(self, client, settings):
        for options, ancestors in (("DENY", "'none'"), ("SAMEORIGIN", "'self'")):
            settings.X_FRAME_OPTIONS = options
            policy = client.get("/accounts/login/").headers["Content-Security-Policy"]
            assert "object-src 'none'" in policy and f"frame-ancestors {ancestors}" in policy

    def test_a_search_finds_newcomers_but_nobody_outside(self, api_login, golden):
        home = Division.objects.filter(organization=User.objects.get(username="golden_data_organizer").organization)
        away = Division.objects.create(
            organization=Organization.objects.create(display_name="Away", slug="away_org"), display_name="Away",
            slug="away_division", audience_auth_group=home.first().audience_auth_group,
        )
        newcomer = Attendee.objects.create(first_name="Zzyzx", last_name="Newcomer", gender="UNSPECIFIED", division=home.first())
        for extra in ({"division": away}, {"division": home.first(), "is_removed": True},
                      {"division": home.first(), "deathday": "2020-01-01"}):
            Attendee.objects.create(first_name="Zzyzx", last_name="Hidden", gender="UNSPECIFIED", **extra)
        names = [["first_name", "contains", "Zzyzx"], "or", ["folks__display_name", "contains", "Zzyzx"]]
        for search in (names, names + ["or", ["visitor_since", "=", "Zzyzx"]]):  # with and without the aggregates
            found = api_login("golden_data_organizer").get(
                "/persons/api/datagrid_data_attendees/", {"take": 20, "skip": 0, "filter": json.dumps(search)},
            ).json()["data"]
            assert [row["id"] for row in found] == [str(newcomer.pk)]


class TestMfaOfTheAdmin:
    """Issue 149."""

    BACKUP = "admin:download_sql_backup"

    @pytest.fixture
    def admin(self, client, django_user_model, settings):
        settings.MFA_ENFORCED = True
        user = django_user_model.objects.create_superuser("root", "root@example.com", "pass-word-1")
        client.force_login(user)
        client.root = user
        return client

    def test_a_password_is_not_enough(self, admin):
        response = admin.get(reverse("admin:index"), follow=False)
        assert response.status_code == 302
        assert reverse("mfa_index") in response["Location"]
        assert reverse("admin:index") not in response["Location"]
        assert "users" in response["Location"]
        with patch("attendees.users.admin.subprocess.run") as dump:
            assert admin.post(reverse(self.BACKUP), {"pwd": "pass-word-1"}).status_code == 302
        dump.assert_not_called()

    def test_the_admin_login_form_is_not_offered(self, admin):
        admin.logout()
        index_resp = admin.get(reverse("admin:index"))
        assert index_resp.status_code == 404
        response = admin.post(reverse("admin:login"), {"username": "root", "password": "pass-word-1"})
        assert response.status_code == 404
        assert "_auth_user_id" not in admin.session

    def test_with_a_code_the_admin_opens(self, admin):
        secret = totp_auth.generate_totp_secret()
        totp_auth.TOTP.activate(admin.root, secret)
        asked = admin.get(reverse("admin:index"))
        assert asked.status_code == 302
        assert asked.url.startswith(reverse("mfa_reauthenticate"))
        assert reverse("admin:index") not in asked.url
        code = totp_auth.format_hotp_value(totp_auth.hotp_value(secret, next(totp_auth.yield_hotp_counters_from_time())))
        reauth = admin.post(asked.url, {"code": code}, follow=False)
        assert reauth.status_code == 302
        assert reauth.url == reverse("users:redirect")
        landed = admin.get(reauth.url, follow=False)
        assert landed.status_code == 302
        assert landed.url == reverse("admin:index")
        assert admin.get(reverse("admin:index")).status_code == 200

    def test_nothing_changes_when_not_enforced(self, admin, settings):
        settings.MFA_ENFORCED = False
        assert admin.get(reverse("admin:index")).status_code == 200


class TestPentestHardening:
    """Authorization boundary regression tests for pentest hardening."""

    def test_ordinary_member_cannot_access_nearest_neighbors_with_own_header(self, api_login, golden):
        client = api_login("golden_member")
        me = client.user.attendee
        target(client, me)
        org = client.user.organization
        own_addr = Address.objects.create(raw="100 Own St", latitude=37.7749, longitude=-122.4194)
        own_place = Place.objects.create(
            organization=org,
            address=own_addr,
            content_type=ContentType.objects.get_for_model(Attendee),
            object_id=str(me.pk),
            display_name="Own Home",
        )
        response = client.get(f"/whereabouts/api/nearest_neighbors_for/{own_place.pk}/", {"take": 50})
        assert response.status_code == 403

        # Privileged organizer with valid target header still works
        org_client = target(api_login("golden_data_organizer"), me)
        allowed = org_client.get(f"/whereabouts/api/nearest_neighbors_for/{own_place.pk}/", {"take": 5})
        assert allowed.status_code == 200

    def test_ordinary_member_cannot_create_or_edit_places_of_others_or_organization(self, api_login, golden):
        client = api_login("golden_member")
        me = client.user.attendee
        wilson = golden.attendee("wong_wilson")
        target(client, me)
        org = client.user.organization
        attendee_ct = ContentType.objects.get_for_model(Attendee)
        org_ct = ContentType.objects.get_for_model(Organization)

        # 1. Cannot create a Place targeting another attendee even with own X-Target-Attendee-Id
        create_resp = client.post(
            "/whereabouts/api/datagrid_data_place/",
            {
                "content_type": attendee_ct.pk,
                "object_id": str(wilson.pk),
                "display_name": "Injected Place",
                "address": {"raw": "999 Inject Rd"},
            },
            format="json",
        )
        assert create_resp.status_code == 403

        # 2. Cannot update or delete the organization's own Place even though it is readable
        org_place = Place.objects.create(
            organization=org,
            address=Address.objects.create(raw="1 Church Way"),
            content_type=org_ct,
            object_id=str(org.pk),
            display_name="Main Campus",
        )
        assert client.patch(
            f"/whereabouts/api/datagrid_data_place/{org_place.pk}/",
            {"display_name": "Hacked Campus"},
            format="json",
        ).status_code == 403
        assert client.delete(f"/whereabouts/api/datagrid_data_place/{org_place.pk}/").status_code == 403
        org_place.refresh_from_db()
        assert org_place.display_name == "Main Campus"

    def test_ordinary_member_cannot_geocode_another_members_or_org_place(self, api_login, golden):
        client = api_login("golden_member")
        wilson = golden.attendee("wong_wilson")
        org = client.user.organization
        other_place = Place.objects.create(
            organization=org,
            address=Address.objects.create(raw="88 Secret Ln"),
            content_type=ContentType.objects.get_for_model(Attendee),
            object_id=str(wilson.pk),
            display_name="Wilson Home",
        )
        org_place = Place.objects.create(
            organization=org,
            address=Address.objects.create(raw="2 Church Way"),
            content_type=ContentType.objects.get_for_model(Organization),
            object_id=str(org.pk),
            display_name="Org HQ",
        )
        with patch("attendees.whereabouts.views.api.update_spatial.CoordinatesService.geocode_address") as geo:
            assert client.post(f"/whereabouts/api/update_spatial_for/{other_place.pk}/").status_code == 404
            assert client.post(f"/whereabouts/api/update_spatial_for/{org_place.pk}/").status_code == 404
            geo.assert_not_called()

    def test_ordinary_member_does_not_receive_merged_primary_uuid_of_stranger(self, api_login, golden):
        wilson = golden.attendee("wong_wilson")
        duplicate = Attendee.objects.create(
            first_name="WilsonDup",
            last_name="Wong",
            division=wilson.division,
            gender="MALE",
            is_removed=True,
            merged_into=wilson,
        )
        member_resp = api_login("golden_member").get(f"/persons/api/datagrid_data_attendee/{duplicate.pk}/")
        assert member_resp.status_code == 404
        assert str(wilson.pk) not in member_resp.content.decode()

        organizer_resp = api_login("golden_data_organizer").get(
            f"/persons/api/datagrid_data_attendee/{duplicate.pk}/"
        )
        assert organizer_resp.status_code == 410
        assert organizer_resp.json()["merged_into"] == str(wilson.pk)

    def test_registration_cannot_reference_cross_organization_assembly_or_registrant(self, api_login, golden, heaven):
        organizer = api_login("golden_data_organizer")
        own_assembly = Assembly.objects.filter(division__organization=organizer.user.organization).first()
        # Cross-org assembly
        resp_assembly = organizer.post(
            "/persons/api/all_registrations/",
            {"assembly": heaven.assembly.pk, "registrant": str(golden.attendee("chen_zhiming").pk)},
            format="json",
        )
        assert resp_assembly.status_code in (400, 403)
        assert not Registration.objects.filter(
            assembly=heaven.assembly, registrant=golden.attendee("chen_zhiming")
        ).exists()
        # Cross-org registrant
        resp_registrant = organizer.post(
            "/persons/api/all_registrations/",
            {"assembly": own_assembly.pk, "registrant": str(heaven.attendee.pk)},
            format="json",
        )
        assert resp_registrant.status_code in (400, 403)
        assert not Registration.objects.filter(
            assembly=own_assembly, registrant=heaven.attendee
        ).exists()

    def test_unaffiliated_and_outsider_do_not_trigger_500_on_places_or_attendings(self, api_login, golden):
        wilson = golden.attendee("wong_wilson")
        unaff = api_login("golden_unaffiliated")
        resp_places = unaff.get("/whereabouts/api/user_places/")
        assert resp_places.status_code == 200
        assert rows(resp_places) == []

        resp_att = target(unaff, wilson).get("/persons/api/attendee_attendings/")
        assert resp_att.status_code == 403

        outsider = api_login("golden_outsider")
        assert outsider.get("/whereabouts/api/user_places/").status_code in (401, 403)
        assert target(outsider, wilson).get("/persons/api/attendee_attendings/").status_code == 403

    def test_production_hides_drf_browsable_api_and_router_roots(self):
        with open("config/settings/production.py", encoding="utf-8") as f:
            prod_settings = f.read()
        assert 'REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"]' in prod_settings
        assert "rest_framework.renderers.JSONRenderer" in prod_settings
        assert 'REST_FRAMEWORK["NUM_PROXIES"]' in prod_settings
        for url_file in (
            "attendees/persons/urls.py",
            "attendees/occasions/urls.py",
            "attendees/whereabouts/urls.py",
        ):
            with open(url_file, encoding="utf-8") as f:
                src = f.read()
            assert "SimpleRouter()" in src

    @pytest.mark.parametrize("path", [
        "/schedule/",
        "/schedule/api/occurrences?start=2020-01-01&end=2030-01-01",
        "/schedule/feed/calendar/upcoming/1/",
        "/schedule/ical/calendar/1/",
        "/auth-token/",
    ])
    def test_unauthenticated_attack_surfaces_are_removed(self, client, path):
        assert client.get(path).status_code == 404
        assert client.post(path, {"username": "x", "password": "y"}).status_code == 404

    def test_user_detail_page_does_not_expose_other_users(self, golden, login):
        outsider = login("golden_outsider")
        assert outsider.get("/users/golden_data_organizer/").status_code == 404
        assert outsider.get("/users/golden_outsider/").status_code == 200

    def test_drf_throttling_enforces_rate_limits(self, api_login, golden):
        from django.core.cache import cache
        from rest_framework.throttling import UserRateThrottle
        from attendees.persons.views.api.all_categories import ApiAllCategoriesViewsSet

        class StrictUserThrottle(UserRateThrottle):
            rate = "2/min"

        cache.clear()
        client = api_login("golden_member")
        orig = ApiAllCategoriesViewsSet.throttle_classes
        ApiAllCategoriesViewsSet.throttle_classes = [StrictUserThrottle]
        try:
            assert client.get("/persons/api/all_categories/").status_code == 200
            assert client.get("/persons/api/all_categories/").status_code == 200
            assert client.get("/persons/api/all_categories/").status_code == 429
        finally:
            ApiAllCategoriesViewsSet.throttle_classes = orig
            cache.clear()

    def test_production_compose_binds_ports_to_loopback(self):
        with open("production.yml", encoding="utf-8") as f:
            compose_src = f.read()
        assert '"127.0.0.1:8008:5000"' in compose_src
        assert '"127.0.0.1:5555:5555"' in compose_src

    def test_attendee_patch_cannot_modify_merged_into(self, api_login, golden):
        client = api_login("golden_data_organizer")
        me = golden.attendee("chen_zhiming")
        wilson = golden.attendee("wong_wilson")
        resp = client.patch(
            f"/persons/api/datagrid_data_attendee/{me.pk}/",
            {"merged_into": str(wilson.pk)},
            format="json",
        )
        assert resp.status_code == 200
        me.refresh_from_db()
        assert me.merged_into_id is None

    def test_merged_attendee_page_does_not_leak_primary_uuid_to_unauthorized_users(self, golden, login):
        wilson = golden.attendee("wong_wilson")
        duplicate = Attendee.objects.create(
            first_name="WilsonDupPage",
            last_name="Wong",
            division=wilson.division,
            gender="MALE",
            is_removed=True,
            merged_into=wilson,
        )
        url = f"/persons/attendee/{duplicate.pk}"
        for username in ("golden_member", "golden_outsider"):
            resp = login(username).get(url)
            assert resp.status_code in (403, 404)
            assert str(wilson.pk) not in str(resp.get("Location", ""))

        organizer_resp = login("golden_data_organizer").get(url)
        assert organizer_resp.status_code == 302
        assert str(wilson.pk) in organizer_resp["Location"]

    def test_outsider_hitting_merge_endpoints_gets_403_not_500(self, api_login, golden):
        wilson = golden.attendee("wong_wilson")
        outsider = api_login("golden_outsider")
        assert outsider.get("/persons/api/datagrid_data_attendee/merge_preview/", {"a": str(wilson.pk), "b": str(wilson.pk)}).status_code == 403
        assert outsider.post(f"/persons/api/datagrid_data_attendee/{wilson.pk}/merge/", {"primary": str(wilson.pk)}, format="json").status_code == 403
        assert outsider.post(f"/persons/api/datagrid_data_attendee/{wilson.pk}/unmerge/").status_code == 403

    def test_malformed_filter_params_return_400_instead_of_500(self, api_login, golden):
        client = api_login("golden_data_organizer")
        me = client.user.attendee
        assert client.get("/persons/api/all_relations/", {"filter": "not-valid-json"}).status_code == 400
        assert client.get("/persons/api/all_relations/", {"relative": "not-valid-json"}).status_code == 400
        assert target(client, me).get("/persons/api/related_attendees/", {"filter": "not-valid-json"}).status_code == 400
        assert client.get("/occasions/api/organization_meet_character_attendance_stats/", {"filter": "not-valid-json"}).status_code == 400
        assert client.get("/occasions/api/organization_meet_character_attendance_stats/", {"sort": "not-valid-json"}).status_code == 400

    def test_orm_traversal_blocked_on_characters_meets_rosters_and_attendees(self, api_login, golden):
        member = api_login("golden_member")
        assert member.get(
            "/occasions/api/organization_characters/",
            {
                "searchOperation": "contains",
                "searchExpr": "assembly__division__organization__user__password",
                "searchValue": "argon2",
            },
        ).status_code == 400
        assert member.get(
            "/occasions/api/organization_meets/",
            {
                "searchOperation": "contains",
                "searchExpr": "assembly__division__organization__user__password",
                "searchValue": "argon2",
            },
        ).status_code == 400
        assert member.get(
            "/occasions/api/organization_meets/",
            {"model": "([invalid-regex"},
        ).status_code == 200
        assert member.get(
            "/occasions/api/organization_meet_rosters/",
            {
                "meets[]": ["sunday_worship"],
                "start": "2026-01-01T00:00:00Z",
                "finish": "2026-12-31T23:59:59Z",
                "filter": '["user__password","startswith","argon2"]',
            },
        ).status_code == 400
        assert member.get(
            "/persons/api/datagrid_data_attendees/",
            {"filter": '["pasts__infos","contains","secret"]'},
        ).status_code == 400

    def test_websocket_refused_when_debug_is_false(self, settings):
        import asyncio
        from config.websocket import websocket_application

        settings.DEBUG = False
        sent = []

        async def receive():
            return {"type": "websocket.connect"}

        async def send(msg):
            sent.append(msg)

        asyncio.run(websocket_application({"type": "websocket"}, receive, send))
        assert sent == [{"type": "websocket.close", "code": 4403}]

    def test_production_start_uses_wsgi_not_asgi(self):
        with open("compose/production/django/start", encoding="utf-8") as f:
            src = f.read()
        assert "gunicorn config.wsgi" in src
        assert "UvicornWorker" not in src

    def test_occurrences_handles_outsider_and_bad_dates_without_500(self, api_login, golden):
        outsider = api_login("golden_outsider")
        assert outsider.get("/occasions/api/organization_occurrences/").status_code == 200
        member = api_login("golden_member")
        assert member.get(
            "/occasions/api/organization_occurrences/",
            {"start": "bad-date", "end": "bad-date"},
        ).status_code == 400

    def test_envelopes_view_sanitizes_css_params_and_report_scopes_meet(self, login, golden):
        client = login("golden_data_organizer")
        env_resp = client.get(
            "/persons/attendingmeet_envelopes/",
            {
                "meet": "d7c8Fd_cfcch_congregation_directory",
                "senderColor": "red; background:url(https://evil.example)",
                "senderInnerWidth": "10rem; position:fixed",
            },
        )
        assert env_resp.status_code == 200
        html = env_resp.content.decode("utf-8")
        assert "evil.example" not in html
        assert "position:fixed" not in html

        bad_report = client.get("/persons/attendingmeet_report/", {"meet": "nonexistent_meet_slug"})
        assert bad_report.status_code == 404

    def test_production_mfa_and_social_auth_defaults(self):
        with open("config/settings/production.py", encoding="utf-8") as f:
            prod_src = f.read()
        assert 'MFA_ENFORCED = env.bool("DJANGO_MFA_ENFORCED", default=True)' in prod_src
        assert 'ADMIN_URL = env("DJANGO_ADMIN_URL")' in prod_src
        assert 'SECURE_REFERRER_POLICY = env("DJANGO_SECURE_REFERRER_POLICY", default="same-origin")' in prod_src

        from django.conf import settings as django_settings
        assert django_settings.SOCIALACCOUNT_EMAIL_AUTHENTICATION is False
        assert django_settings.SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT is False



