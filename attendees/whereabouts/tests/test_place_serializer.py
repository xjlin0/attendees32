import pytest
import datetime
import uuid
from unittest.mock import patch, MagicMock
from django.contrib.contenttypes.models import ContentType
from django.contrib.auth.models import Group
from attendees.whereabouts.models.organization import Organization
from attendees.whereabouts.models.division import Division
from attendees.whereabouts.models.place import Place
from attendees.persons.models import Attendee, Folk, FolkAttendee, Category, Relation
from address.models import Address, Locality, State, Country
from attendees.whereabouts.serializers.place_serializer import PlaceSerializer


@pytest.mark.django_db
class TestPlaceSerializer:

    def test_attendee_id_resolves_from_attendee(self):
        # Mock Place instance linked to an Attendee
        mock_place = MagicMock()
        mock_place.content_type.model = 'attendee'
        mock_place.object_id = '123e4567-e89b-12d3-a456-426614174000'
        mock_place.distance_miles = None
        mock_place.address = None

        serializer = PlaceSerializer(mock_place)
        
        # Verify it just returns the object_id directly
        assert serializer.data['attendee_id'] == '123e4567-e89b-12d3-a456-426614174000'

    @patch('attendees.whereabouts.serializers.place_serializer.FolkAttendee')
    def test_attendee_id_resolves_from_folk_using_display_order(self, mock_folk_attendee):
        # Mock Place instance linked to a Folk
        mock_place = MagicMock()
        mock_place.content_type.model = 'folk'
        mock_place.object_id = '999e4567-e89b-12d3-a456-426614174000'
        mock_place.distance_miles = None
        mock_place.address = None

        # Mock the Django ORM query chain: each folk's first current member, by display order
        # (FolkAttendee.objects.select_related().filter().order_by().distinct()).
        mock_query_result = MagicMock()
        mock_query_result.folk_id = uuid.UUID('999e4567-e89b-12d3-a456-426614174000')
        mock_query_result.attendee_id = 'winner-attendee-uuid'
        mock_query_result.attendee.division.infos = {"acronym": "MCK"}
        mock_query_result.attendee.infos = {"names": {"original": "Mock Winner"}}

        query = mock_folk_attendee.objects.select_related.return_value.filter
        query.return_value.order_by.return_value.distinct.return_value = [mock_query_result]

        serializer = PlaceSerializer(mock_place)

        assert serializer.data['attendee_id'] == 'winner-attendee-uuid'
        assert serializer.data['attendee_name'] == 'MCK Mock Winner'
        # Verify the query was built correctly with valid filters
        _, kwargs = query.call_args
        assert kwargs['folk_id__in'] == [uuid.UUID('999e4567-e89b-12d3-a456-426614174000')]
        assert kwargs['is_removed'] is False
        query.return_value.order_by.assert_called_once_with('folk_id', 'display_order')

    def test_attendee_id_with_unrelated_content_type(self):
        mock_place = MagicMock()
        mock_place.content_type.model = 'organization'
        mock_place.object_id = 1
        mock_place.distance_miles = None
        mock_place.address = None

        serializer = PlaceSerializer(mock_place)
        assert serializer.data['attendee_id'] is None

    def test_distance_serialization(self):
        mock_place = MagicMock()
        mock_place.content_type.model = 'attendee'
        mock_place.object_id = '123'
        mock_place.address = None
        
        # Scenario 1: distance_miles is present but no azimuth
        mock_place.distance_miles = 1.2345
        mock_place.azimuth = None
        serializer1 = PlaceSerializer(mock_place)
        assert serializer1.data['distance'] == "1.2 miles"

        # Scenario 1.5: distance_miles and azimuth are present
        mock_place.distance_miles = 1.2345
        mock_place.azimuth = 3.14159  # roughly 180 degrees (South)
        serializer1_5 = PlaceSerializer(mock_place)
        assert serializer1_5.data['distance'] == "1.2 miles S"

        # Scenario 2: distance_miles is explicitly None
        mock_place.distance_miles = None
        serializer2 = PlaceSerializer(mock_place)
        assert serializer2.data['distance'] is None

        # Scenario 3: distance_miles attribute doesn't exist at all
        del mock_place.distance_miles
        serializer3 = PlaceSerializer(mock_place)
        assert serializer3.data['distance'] is None

    def test_attendee_id_and_name_from_target_attributes(self):
        mock_place = MagicMock()
        mock_place.content_type.model = 'folk'
        mock_place.__dict__['target_attendee_id'] = 'cached-attendee-uuid'
        mock_place.__dict__['target_attendee_name'] = 'DEV Jane Doe'
        mock_place.distance_miles = None
        mock_place.address = None

        serializer = PlaceSerializer(mock_place)
        assert serializer.data['attendee_id'] == 'cached-attendee-uuid'
        assert serializer.data['attendee_name'] == 'DEV Jane Doe'

    def test_attendee_id_resolves_from_folk_with_real_db_filtering(self):
        """
        Integration test referencing test_place setup:
        Verify fallback query filters out inactive/removed family members (Husband display_order=0)
        and resolves to active member (Wife display_order=1).
        """
        folk_category, _ = Category.objects.get_or_create(id=0, defaults={"type": "folk", "display_name": "folk"})
        attending_category, _ = Category.objects.get_or_create(id=25, defaults={"type": "attending", "display_name": "attending"})
        Relation.objects.get_or_create(id=0, defaults={"title": "self", "gender": "unspecified"})
        Relation.objects.get_or_create(id=1, defaults={"title": "spouse", "gender": "unspecified"})

        org = Organization.objects.create(slug="ser-org", display_name="Serializer Org")
        auth_group = Group.objects.create(name="ser-group")
        div = Division.objects.create(organization=org, slug="ser-div", display_name="Serializer Div", audience_auth_group=auth_group, infos={"acronym": "SR"})
        country = Country.objects.create(name="USA", code="US")
        state = State.objects.create(name="California", code="CA", country=country)
        locality = Locality.objects.create(name="Hayward", postal_code="94541", state=state)
        address = Address.objects.create(raw="456 Elm St", locality=locality)

        husband = Attendee.objects.create(first_name="Husband", last_name="Old", division=div, gender="male", infos={"names": {"original": "Husband Old"}})
        wife = Attendee.objects.create(first_name="Wife", last_name="Active", division=div, gender="female", infos={"names": {"original": "Wife Active"}})

        family_folk = Folk.objects.create(division=div, category=folk_category)
        past_date = datetime.date.today() - datetime.timedelta(days=10)
        FolkAttendee.objects.create(folk=family_folk, attendee=husband, role_id=0, display_order=0, finish=past_date)
        FolkAttendee.objects.create(folk=family_folk, attendee=wife, role_id=1, display_order=1, finish=None)

        folk_ct = ContentType.objects.get_for_model(Folk)
        place = Place.objects.create(
            content_type=folk_ct,
            object_id=str(family_folk.id),
            organization=org,
            address=address,
            display_name="Family Residence",
            display_order=1,
        )

        serializer = PlaceSerializer(place)
        data = serializer.data
        assert data['attendee_id'] == str(wife.id)
        assert data['attendee_name'] == "SR Wife Active"

    def test_address_update_resets_coordinates_when_location_fields_change(self):
        """
        Verify that updating an address with new location components (e.g. street_number, route)
        resets latitude and longitude to None so that re-geocoding is triggered in viewsets.
        """
        org = Organization.objects.create(slug="geo-org", display_name="Geo Org")
        country = Country.objects.create(name="USA", code="US")
        state = State.objects.create(name="California", code="CA", country=country)
        locality = Locality.objects.create(name="Hayward", postal_code="94541", state=state)
        old_address = Address.objects.create(
            street_number="123",
            route="Old St",
            raw="123 Old St",
            locality=locality,
            latitude=37.7749,
            longitude=-122.4194,
        )
        ctype_org = ContentType.objects.get_for_model(Organization)
        place = Place.objects.create(
            content_type=ctype_org,
            object_id=str(org.id),
            organization=org,
            address=old_address,
            display_name="Old Office",
        )
        assert place.address.latitude == 37.7749
        assert place.address.longitude == -122.4194

        update_payload = {
            "id": place.id,
            "display_name": "New Office",
            "address": {
                "id": old_address.id,
                "street_number": "456",
                "route": "New Ave",
                "raw": "456 New Ave",
                "latitude": 37.7749,
                "longitude": -122.4194,
                "locality": {
                    "name": "Hayward",
                    "postal_code": "94541",
                    "state": {
                        "name": "California",
                        "code": "CA",
                        "country": {
                            "name": "USA",
                            "code": "US",
                        }
                    }
                }
            }
        }
        serializer = PlaceSerializer(instance=place, data=update_payload)
        serializer._kwargs = {"data": update_payload}
        updated_place = serializer.update(place, {"display_name": "New Office"})
        
        assert updated_place.address.street_number == "456"
        assert updated_place.address.route == "New Ave"
        assert updated_place.address.latitude is None
        assert updated_place.address.longitude is None

    def test_duplicate_place_raises_validation_error_instead_of_integrity_error(self):
        from rest_framework import serializers as drf_serializers

        org = Organization.objects.create(slug="dup-org", display_name="Dup Org")
        country = Country.objects.create(name="USA", code="US")
        state = State.objects.create(name="California", code="CA", country=country)
        locality = Locality.objects.create(name="Hayward", postal_code="94541", state=state)
        address = Address.objects.create(
            street_number="789",
            route="Dup St",
            raw="789 Dup St",
            name="Main address",
            locality=locality,
        )
        ctype_org = ContentType.objects.get_for_model(Organization)
        existing = Place.objects.create(
            content_type=ctype_org,
            object_id=str(org.id),
            organization=org,
            address=address,
            display_name="Main",
        )

        # 1. Duplicate with same address id fails validation cleanly
        dup_payload_with_id = {
            "organization": org.id,
            "content_type": ctype_org.id,
            "object_id": str(org.id),
            "display_name": "Duplicate",
            "address": {
                "id": address.id,
                "street_number": "789",
                "route": "Dup St",
                "raw": "789 Dup St",
            },
        }
        ser = PlaceSerializer(data=dup_payload_with_id)
        assert not ser.is_valid()
        assert "non_field_errors" in ser.errors

        # 2. Duplicate without address id (matching existing address in create) raises ValidationError (400), not IntegrityError (500)
        dup_payload_without_id = {
            "content_type": ctype_org.id,
            "object_id": str(org.id),
            "display_name": "Main",
            "address": {
                "street_number": "789",
                "route": "Dup St",
                "raw": "789 Dup St",
                "city": "Hayward",
                "postal_code": "94541",
                "state_id": state.id,
            },
        }
        ser2 = PlaceSerializer(data=dup_payload_without_id)
        assert ser2.is_valid(), ser2.errors
        with pytest.raises(drf_serializers.ValidationError):
            ser2.save(organization=org)

        # 3. Soft-deleting existing place allows creating a new active place with the same address
        existing.delete()
        ser3 = PlaceSerializer(data=dup_payload_without_id)
        assert ser3.is_valid(), ser3.errors
        recreated = ser3.save(organization=org)
        assert recreated.address_id == address.id

    def test_place_minimal_serializer_put_preserves_omitted_fields_and_rejects_duplicate(self):
        from attendees.whereabouts.serializers import PlaceMinimalSerializer

        org = Organization.objects.create(slug="min-org", display_name="Min Org")
        country = Country.objects.create(name="USA", code="US")
        state = State.objects.create(name="California", code="CA", country=country)
        locality = Locality.objects.create(name="Hayward", postal_code="94541", state=state)
        address = Address.objects.create(raw="101 Min St", locality=locality)
        ctype_org = ContentType.objects.get_for_model(Organization)
        existing = Place.objects.create(
            content_type=ctype_org,
            object_id=str(org.id),
            organization=org,
            address=address,
            display_name="Original",
        )

        # Full PUT omitting organization, content_type, object_id, address preserves them
        ser = PlaceMinimalSerializer(instance=existing, data={"display_name": "Renamed"})
        assert ser.is_valid(), ser.errors
        for omitted in ("organization", "content_type", "object_id", "address"):
            assert omitted not in ser.validated_data
        updated = ser.save()
        updated.refresh_from_db()
        assert updated.display_name == "Renamed"
        assert updated.organization_id == org.id
        assert updated.content_type_id == ctype_org.id
        assert updated.object_id == str(org.id)
        assert updated.address_id == address.id

        # Duplicate create is rejected cleanly
        dup = PlaceMinimalSerializer(
            data={
                "organization": org.id,
                "content_type": ctype_org.id,
                "object_id": str(org.id),
                "address": address.id,
                "display_name": "Dup",
            }
        )
        assert not dup.is_valid()
        assert "non_field_errors" in dup.errors
