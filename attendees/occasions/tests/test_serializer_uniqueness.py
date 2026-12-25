from datetime import timedelta

import pytest
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.utils import timezone
from rest_framework.test import APIClient

from attendees.occasions.models import Assembly, Attendance, Character, Gathering, Meet, Team
from attendees.occasions.serializers import AttendanceSerializer, GatheringSerializer
from attendees.persons.models import Attendee, Attending, AttendingMeet, Category, Registration, Relation
from attendees.persons.serializers import AttendingMeetEtcSerializer
from attendees.users.models import User
from attendees.whereabouts.models import Division, Organization

pytestmark = pytest.mark.django_db


def _create_occasion_fixtures():
    org = Organization.objects.create(slug="uniq-org", display_name="Uniq Org")
    group = Group.objects.create(name="uniq-group")
    div = Division.objects.create(
        organization=org,
        slug="uniq-div",
        display_name="Uniq Div",
        audience_auth_group=group,
    )
    Category.objects.get_or_create(
        id=0, defaults={"type": "folk", "display_name": "folk"}
    )
    Relation.objects.get_or_create(
        id=0, defaults={"title": "self", "gender": "unspecified"}
    )
    cat_assembly, _ = Category.objects.get_or_create(
        id=33, defaults={"type": "assembly", "display_name": "normal"}
    )
    cat_attendance, _ = Category.objects.get_or_create(
        id=1, defaults={"type": "attendance", "display_name": "scheduled"}
    )
    cat_attending, _ = Category.objects.get_or_create(
        id=25, defaults={"type": "attending", "display_name": "normal"}
    )
    assembly = Assembly.objects.create(
        division=div,
        slug="uniq-assembly",
        display_name="Uniq Assembly",
        category=cat_assembly,
    )
    ct = ContentType.objects.get_for_model(Organization)
    meet = Meet.objects.create(
        assembly=assembly,
        slug="uniq-meet",
        display_name="Uniq Meet",
        site_type=ct,
        site_id=str(org.id),
        start=timezone.now() - timedelta(days=1),
        finish=timezone.now() + timedelta(days=30),
    )
    start_time = timezone.now().replace(microsecond=0)
    gathering = Gathering.objects.create(
        meet=meet,
        site_type=ct,
        site_id=str(org.id),
        start=start_time,
        finish=start_time + timedelta(hours=1),
        display_name="Uniq Gathering",
    )
    team = Team.objects.create(
        meet=meet,
        slug="uniq-team",
        display_name="Uniq Team",
        site_type=ct,
        site_id=str(org.id),
    )
    character = Character.objects.create(
        assembly=assembly, slug="uniq-char", display_name="Uniq Char"
    )
    attendee = Attendee.objects.create(
        division=div, first_name="Jane", last_name="Doe", gender="female"
    )
    registration = Registration.objects.create(assembly=assembly, registrant=attendee)
    attending = Attending.objects.create(
        attendee=attendee, registration=registration, category=cat_attending
    )
    return {
        "org": org,
        "meet": meet,
        "ct": ct,
        "start_time": start_time,
        "gathering": gathering,
        "team": team,
        "character": character,
        "attending": attending,
        "cat_attendance": cat_attendance,
    }


class TestAttendanceSerializerUniqueness:
    def test_duplicate_attendance_returns_validation_error_and_http_400(self):
        fx = _create_occasion_fixtures()
        existing = Attendance.objects.create(
            gathering=fx["gathering"],
            attending=fx["attending"],
            character=fx["character"],
            team=fx["team"],
            start=fx["start_time"],
            category=fx["cat_attendance"],
        )

        payload = {
            "gathering": fx["gathering"].id,
            "attending": fx["attending"].id,
            "character": fx["character"].id,
            "team": fx["team"].id,
            "start": fx["start_time"].isoformat(),
            "category": fx["cat_attendance"].id,
        }

        # Serializer validation rejects duplicate cleanly
        serializer = AttendanceSerializer(data=payload)
        assert not serializer.is_valid()
        assert "non_field_errors" in serializer.errors

        # Updating the existing instance itself is allowed
        update_ser = AttendanceSerializer(instance=existing, data=payload, partial=True)
        assert update_ser.is_valid(), update_ser.errors

        # API POST returns HTTP 400 (not 500 IntegrityError)
        user = User.objects.create_superuser(
            username="uniq_admin",
            email="uniq_admin@example.com",
            password="Strong_Password_123!",
            organization=fx["org"],
        )
        client = APIClient()
        client.force_login(user)
        response = client.post(
            "/occasions/api/coworker_organization_attendances/",
            payload,
            format="json",
        )
        assert response.status_code == 400

        # Soft-deleting existing record allows creating a new active record
        existing.delete()
        recreate_ser = AttendanceSerializer(data=payload)
        assert recreate_ser.is_valid(), recreate_ser.errors

    def test_attendance_serializer_allows_omitting_optional_team_and_start(self):
        fx = _create_occasion_fixtures()
        payload = {
            "gathering": fx["gathering"].id,
            "attending": fx["attending"].id,
            "character": fx["character"].id,
            "category": fx["cat_attendance"].id,
        }
        serializer = AttendanceSerializer(data=payload)
        assert serializer.is_valid(), serializer.errors

    def test_attendance_put_without_team_and_start_preserves_existing_values(self):
        fx = _create_occasion_fixtures()
        existing = Attendance.objects.create(
            gathering=fx["gathering"],
            attending=fx["attending"],
            character=fx["character"],
            team=fx["team"],
            start=fx["start_time"],
            category=fx["cat_attendance"],
        )
        put_payload = {
            "gathering": fx["gathering"].id,
            "attending": fx["attending"].id,
            "character": fx["character"].id,
            "category": fx["cat_attendance"].id,
            "display_order": 5,
        }
        serializer = AttendanceSerializer(instance=existing, data=put_payload)
        assert serializer.is_valid(), serializer.errors
        assert "team" not in serializer.validated_data
        assert "start" not in serializer.validated_data
        updated = serializer.save()
        updated.refresh_from_db()
        assert updated.team_id == fx["team"].id
        assert updated.start == fx["start_time"]
        assert updated.display_order == 5


class TestGatheringSerializerUniqueness:
    def test_duplicate_gathering_returns_validation_error(self):
        fx = _create_occasion_fixtures()
        payload = {
            "meet": fx["meet"].id,
            "site_type": fx["ct"].id,
            "site_id": str(fx["org"].id),
            "start": fx["start_time"].isoformat(),
            "finish": (fx["start_time"] + timedelta(hours=1)).isoformat(),
            "display_name": "Duplicate Gathering",
        }

        # Duplicate is rejected with validation error
        serializer = GatheringSerializer(data=payload)
        assert not serializer.is_valid()
        assert "non_field_errors" in serializer.errors

        # Updating existing gathering itself is allowed
        update_ser = GatheringSerializer(
            instance=fx["gathering"], data=payload, partial=True
        )
        assert update_ser.is_valid(), update_ser.errors

        # Soft-deleting existing gathering allows creating a new active gathering
        fx["gathering"].delete()
        recreate_ser = GatheringSerializer(data=payload)
        assert recreate_ser.is_valid(), recreate_ser.errors

    def test_gathering_put_without_site_id_preserves_existing_site_id(self):
        fx = _create_occasion_fixtures()
        existing = fx["gathering"]
        assert existing.site_id == str(fx["org"].id)
        put_payload = {
            "meet": fx["meet"].id,
            "site_type": fx["ct"].id,
            "start": fx["start_time"].isoformat(),
            "finish": (fx["start_time"] + timedelta(hours=2)).isoformat(),
            "display_name": "Updated Gathering",
        }
        serializer = GatheringSerializer(instance=existing, data=put_payload)
        assert serializer.is_valid(), serializer.errors
        assert "site_id" not in serializer.validated_data
        updated = serializer.save()
        updated.refresh_from_db()
        assert updated.site_id == str(fx["org"].id)
        assert updated.display_name == "Updated Gathering"


class TestAttendingMeetEtcSerializerUniqueness:
    def test_put_without_team_preserves_team_and_rejects_duplicate(self):
        fx = _create_occasion_fixtures()
        finish_time = fx["start_time"] + timedelta(days=30)
        am = AttendingMeet.objects.create(
            attending=fx["attending"],
            meet=fx["meet"],
            character=fx["character"],
            team=fx["team"],
            category=fx["cat_attendance"],
            start=fx["start_time"],
            finish=finish_time,
        )
        put_payload = {
            "attending": fx["attending"].id,
            "meet": fx["meet"].id,
            "character": fx["character"].id,
            "category": fx["cat_attendance"].id,
            "start": fx["start_time"].isoformat(),
            "finish": finish_time.isoformat(),
        }
        ser = AttendingMeetEtcSerializer(instance=am, data=put_payload)
        assert ser.is_valid(), ser.errors
        assert "team" not in ser.validated_data
        updated = ser.save()
        updated.refresh_from_db()
        assert updated.team_id == fx["team"].id

        dup_payload = {**put_payload, "team": fx["team"].id}
        dup_ser = AttendingMeetEtcSerializer(data=dup_payload)
        assert not dup_ser.is_valid()
        assert "non_field_errors" in dup_ser.errors
