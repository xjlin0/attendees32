"""
Who may read and write meets, gatherings and attendances over the API.

- Nobody reads or writes another organization's, whichever id in the request
  points there.
- API tokens only read, and only the meets whose allowed_groups name them.
- Browser sessions keep writing within their own organization.
"""
from datetime import timedelta
from types import SimpleNamespace

import pytest
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from attendees.occasions.models import Assembly, Attendance, Character, Gathering, Meet, Team
from attendees.persons.models import Attendee, Attending, AttendingMeet, Category, Utility
from attendees.persons.tests.test_tally_integration import (  # noqa: F401 (fixtures)
    meet,
    organization,
    provisioned,
    token_client,
    vocabulary,
)
from attendees.users.models import User
from attendees.whereabouts.models import Division, Organization

pytestmark = pytest.mark.django_db

ATTENDANCES = "/occasions/api/organization_meet_character_attendances/"
GATHERINGS = "/occasions/api/organization_team_gatherings/"
MEETS = "/occasions/api/organization_meets/"


def make_meet(org, slug, allowed_groups):
    """A meet with one gathering, one person enrolled and that person's attendance."""
    audience, _ = Group.objects.get_or_create(name="organization_participant")
    division = Division.objects.create(
        organization=org, slug=f"{slug}_division", display_name=slug, audience_auth_group=audience, infos={}
    )
    assembly = Assembly.objects.create(
        division=division, slug=f"{slug}_assembly", display_name=slug,
        category=Category.objects.filter(type="assembly").first(), infos={},
    )
    character = Character.objects.create(
        assembly=assembly, slug=f"{slug}_character", display_name=slug, type="normal", infos={}
    )
    now = timezone.now()
    site = {"site_type": ContentType.objects.get_for_model(Organization), "site_id": str(org.id)}
    the_meet = Meet.objects.create(
        assembly=assembly, major_character=character, slug=slug, display_name=slug, start=now,
        finish=now + timedelta(days=30), shown_audience=True, audience_editable=False,
        infos={**Utility.meet_infos(), "allowed_groups": allowed_groups}, **site,
    )
    gathering = Gathering.objects.create(
        meet=the_meet, start=now, finish=now + timedelta(hours=1), display_name=slug, infos={}, **site
    )
    attendee = Attendee.objects.create(
        division=division, first_name="Someone", last_name=slug, gender="UNSPECIFIED", infos=Utility.attendee_infos()
    )
    attending = Attending.objects.filter(attendee=attendee).first() or Attending.objects.create(attendee=attendee)
    AttendingMeet.objects.create(
        attending=attending, meet=the_meet, character=character, start=now, finish=now + timedelta(days=30),
        category_id=1,
    )
    return SimpleNamespace(
        division=division, assembly=assembly, character=character, meet=the_meet, gathering=gathering,
        attending=attending,
        team=Team.objects.create(meet=the_meet, slug=f"{slug}_team", display_name=slug, infos={}, **site),
        attendance=Attendance.objects.create(
            gathering=gathering, attending=attending, character=character, category_id=1, infos={"note": "private"}
        ),
    )


@pytest.fixture
def world(provisioned):  # noqa: F811
    org = provisioned["organization"]
    org.refresh_from_db()
    org.infos["groups_see_all_meets_attendees"].append("data_organizer")
    org.save()
    foreign_org = Organization.objects.create(
        slug="foreign", display_name="Foreign", infos={"groups_see_all_meets_attendees": [], "counselor": []}
    )
    staff = User.objects.create(username="staff", email="staff@example.org", organization=org)
    staff.groups.add(Group.objects.get_or_create(name="data_organizer")[0])
    member = User.objects.create(username="member", email="member@example.org", organization=org)
    own = make_meet(org, "own", ["data_organizer", "tally_integration"])
    for user in (staff, member):
        Attendee.objects.create(
            division=own.division, user=user, first_name=user.username, gender="UNSPECIFIED",
            infos=Utility.attendee_infos(),
        )

    def session(user):
        client = APIClient()
        client.force_login(user)
        return client

    return SimpleNamespace(
        own=own,
        ungranted=make_meet(org, "ungranted", ["data_organizer"]),
        foreign=make_meet(foreign_org, "foreign", ["data_organizer", "tally_integration"]),
        token=token_client(provisioned["token"]),
        staff=session(staff),
        staff_user=staff,
        member=session(member),
    )


def new_gathering(place, **changes):
    start = place.gathering.start + timedelta(days=1)
    return {
        "meet": place.meet.id, "display_name": "new", "start": start.isoformat(),
        "finish": (start + timedelta(hours=1)).isoformat(),
        "site_type": place.gathering.site_type_id, "site_id": place.gathering.site_id, **changes,
    }


class TestAnotherOrganizationIsOutOfReach:
    @pytest.mark.parametrize("who", ["staff", "member"])
    @pytest.mark.parametrize("gathering_from", ["own", "foreign"])
    def test_posting_a_foreign_attendance_id(self, world, who, gathering_from):
        target = world.foreign.attendance
        response = getattr(world, who).post(
            ATTENDANCES,
            {"id": target.id, "gathering": getattr(world, gathering_from).gathering.id, "infos": {"hacked": 1}},
            format="json",
        )
        assert response.status_code == 404
        assert "private" not in response.content.decode()
        target.refresh_from_db()
        assert target.infos == {"note": "private"}
        assert target.gathering_id == world.foreign.gathering.id

    def test_posting_a_foreign_attending_and_gathering_without_an_id(self, world):
        response = world.staff.post(
            ATTENDANCES,
            {"attending": world.foreign.attending.id, "gathering": world.foreign.gathering.id, "infos": {"hacked": 1}},
            format="json",
        )
        assert response.status_code == 400
        world.foreign.attendance.refresh_from_db()
        assert world.foreign.attendance.infos == {"note": "private"}

    @pytest.mark.parametrize("attending_from", ["own", "foreign"])
    @pytest.mark.parametrize("name_meet_by", ["id", "slug", None])
    def test_no_gathering_is_made_in_a_foreign_meet(self, world, attending_from, name_meet_by):
        if attending_from == "own" and name_meet_by is None:
            pytest.skip("the meet is then inferred from an own attending")
        before = Gathering.objects.count()
        data = {"attending": getattr(world, attending_from).attending.id, "start": "2030-01-01T10:00:00Z"}
        if name_meet_by:
            data["meet"] = getattr(world.foreign.meet, name_meet_by)
        response = world.staff.post(ATTENDANCES, data, format="json")
        assert response.status_code == 400
        assert Gathering.objects.count() == before

    @pytest.mark.parametrize("field", ["gathering", "attending", "character", "team"])
    def test_an_own_attendance_cannot_be_pointed_at_a_foreign_record(self, world, field):
        own = world.own.attendance
        before = getattr(own, f"{field}_id")
        response = world.staff.patch(
            f"{ATTENDANCES}{own.id}/", {field: getattr(world.foreign, field).id}, format="json"
        )
        assert response.status_code == 400
        own.refresh_from_db()
        assert getattr(own, f"{field}_id") == before

    def test_gatherings(self, world):
        before = Gathering.objects.count()
        assert world.staff.post(GATHERINGS, new_gathering(world.foreign), format="json").status_code == 400
        assert Gathering.objects.count() == before
        response = world.staff.patch(
            f"{GATHERINGS}{world.own.gathering.id}/", {"meet": world.foreign.meet.id}, format="json"
        )
        assert response.status_code == 400

    @pytest.mark.parametrize("field, record", [("assembly", "assembly"), ("major_character", "character")])
    def test_meets(self, world, field, record):
        response = world.staff.patch(
            f"{MEETS}{world.own.meet.id}/", {field: getattr(world.foreign, record).id}, format="json"
        )
        assert response.status_code == 400
        world.own.meet.refresh_from_db()
        assert world.own.meet.assembly_id == world.own.assembly.id
        assert world.own.meet.major_character_id == world.own.character.id

    @pytest.mark.parametrize("place, status", [("own", 201), ("foreign", 404)])
    def test_a_new_attendee_only_joins_an_own_gathering(self, world, place, status):
        target = getattr(world, place)
        before = AttendingMeet.objects.filter(meet=target.meet).count()
        response = world.staff.post(
            "/persons/api/datagrid_data_attendee/",
            {"first_name": "New", "last_name": "Comer", "gender": "UNSPECIFIED", "division": world.own.division.id,
             "infos": Utility.attendee_infos()},
            format="json", HTTP_X_TARGET_ATTENDEE_ID="new", HTTP_X_JOIN_GATHERING=str(target.gathering.id),
        )
        assert response.status_code == status, response.content
        assert AttendingMeet.objects.filter(meet=target.meet).count() == before + (status == 201)

    def test_a_foreign_assembly_under_an_own_division_url(self, world):
        prefix = f"/occasions/api/{world.own.division.slug}/{world.foreign.assembly.slug}"
        window = {
            "start": (world.foreign.gathering.start - timedelta(days=1)).isoformat(),
            "finish": (world.foreign.gathering.finish + timedelta(days=1)).isoformat(),
            "meets[]": world.foreign.meet.slug, "characters[]": world.foreign.character.slug,
        }
        for endpoint in ("assembly_meet_attendances", "assembly_meet_gatherings"):
            response = world.staff.get(f"{prefix}/{endpoint}/", window)
            assert response.status_code == 200
            assert response.json()["data"] == []


class TestTokensOnlyReadWhatTheyAreGranted:
    @pytest.mark.parametrize("place", ["own", "ungranted", "foreign"])
    @pytest.mark.parametrize("endpoint, record", [(ATTENDANCES, "attendance"), (GATHERINGS, "gathering"), (MEETS, "meet")])
    def test_every_write_is_refused(self, world, endpoint, record, place):
        target = getattr(getattr(world, place), record)
        for method in ("patch", "put", "delete"):
            response = getattr(world.token, method)(f"{endpoint}{target.id}/", {"infos": {"hacked": 1}}, format="json")
            assert response.status_code == 403
        assert world.token.post(endpoint, {"id": target.id}, format="json").status_code == 403
        modified = target.modified
        target.refresh_from_db()
        assert target.modified == modified and not target.is_removed

    @pytest.mark.parametrize("url", [
        f"{GATHERINGS}{{gathering}}/generate_attendances/",
        "/persons/api/fast_onboard_attendee/",
        "/occasions/api/user_assembly_meets/",
        "/occasions/api/family_organization_attendances/",
        "/occasions/api/family_organization_gatherings/",
        "/occasions/api/coworker_organization_attendances/",
        "/occasions/api/{division}/{assembly}/assembly_meet_attendances/",
        "/occasions/api/{division}/{assembly}/assembly_meet_gatherings/",
    ])
    def test_no_other_door_to_the_same_records(self, world, url):
        url = url.format(
            gathering=world.own.gathering.id, division=world.own.division.slug, assembly=world.own.assembly.slug
        )
        # Those still wrapped in login_required send a token to the login page instead.
        assert world.token.post(url, {}, format="json").status_code in (302, 403)

    def test_a_superusers_token_is_read_only_too(self, world):
        world.staff_user.is_superuser = True
        world.staff_user.save()
        client = token_client(Token.objects.create(user=world.staff_user).key)
        assert client.delete(f"{ATTENDANCES}{world.own.attendance.id}/").status_code == 403

    @pytest.mark.parametrize("endpoint, record", [(ATTENDANCES, "attendance"), (GATHERINGS, "gathering"), (MEETS, "meet")])
    def test_reading_follows_the_meets_allowed_groups(self, world, endpoint, record):
        slugs = [world.own.meet.slug, world.ungranted.meet.slug, world.foreign.meet.slug]
        listed = {row["id"] for row in world.token.get(endpoint, {"meets[]": slugs, "take": 100}).json()["data"]}
        assert getattr(world.own, record).id in listed
        assert getattr(world.ungranted, record).id not in listed
        assert getattr(world.foreign, record).id not in listed

        assert world.token.get(f"{endpoint}{getattr(world.own, record).id}/").status_code == 200
        assert world.token.get(f"{endpoint}{getattr(world.ungranted, record).id}/").status_code == 404
        assert world.token.get(f"{endpoint}{getattr(world.foreign, record).id}/").status_code == 404

    @pytest.mark.parametrize("endpoint, column", [(ATTENDANCES, "gathering"), (GATHERINGS, "meet")])
    def test_group_counts_follow_them_too(self, world, endpoint, column):
        params = {
            "meets[]": [world.own.meet.slug, world.ungranted.meet.slug],
            "group": f'[{{"selector":"{column}","desc":false,"isExpanded":false}}]',
        }
        assert len(world.token.get(endpoint, params).json()["data"]) == 1
        assert len(world.staff.get(endpoint, params).json()["data"]) == 2


class TestSessionsKeepWorking:
    def test_staff_still_write_attendances(self, world):
        own = world.own
        updated = world.staff.post(
            ATTENDANCES, {"attending": own.attending.id, "gathering": own.gathering.id, "infos": {"seen": 1}},
            format="json",
        )
        assert updated.status_code == 201
        assert updated.json()["id"] == own.attendance.id

        created = world.staff.post(
            ATTENDANCES, {"attending": own.attending.id, "meet": own.meet.slug, "start": "2030-01-01T10:00:00Z"},
            format="json",
        )
        assert created.status_code == 201, created.content
        url = f"{ATTENDANCES}{created.json()['id']}/"
        assert world.staff.patch(url, {"team": own.team.id}, format="json").status_code == 200
        assert world.staff.delete(url).status_code == 204

    def test_staff_still_write_gatherings_and_meets(self, world):
        assert world.staff.post(GATHERINGS, new_gathering(world.own), format="json").status_code == 201
        response = world.staff.patch(f"{MEETS}{world.own.meet.id}/", {"display_name": "renamed"}, format="json")
        assert response.status_code == 200

    def test_staff_still_read_a_meet_tally_was_not_granted(self, world):
        response = world.staff.get(ATTENDANCES, {"meets[]": world.ungranted.meet.slug})
        assert response.json()["totalCount"] == 1

    def test_a_member_cannot_post_over_what_patch_already_refuses(self, world):
        target = world.own.attendance
        assert world.member.patch(f"{ATTENDANCES}{target.id}/", {}, format="json").status_code == 404
        for data in ({"id": target.id}, {"attending": world.own.attending.id}):
            response = world.member.post(
                ATTENDANCES, {**data, "gathering": world.own.gathering.id, "infos": {"hacked": 1}}, format="json"
            )
            assert response.status_code == 404
        target.refresh_from_db()
        assert target.infos == {"note": "private"}
