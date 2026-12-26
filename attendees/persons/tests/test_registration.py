import pytest
from attendees.users.models import User
from attendees.persons.models.enum import GenderEnum
from attendees.persons.models import Attendee, Attending, Category, Registration, Relation
from attendees.persons.serializers import RegistrationSerializer
from attendees.persons.serializers.attending_minimal_serializer import AttendingMinimalSerializer
from attendees.whereabouts.models import Division, Organization
from attendees.occasions.models import Assembly
from django.contrib.auth.models import Group


@pytest.mark.django_db
class TestRegistration:
    def setup_method(self):
        self.organization = Organization.objects.create(display_name="Test Organization")
        self.group = Group.objects.create(name="Test Group")
        self.division = Division.objects.create(
            organization=self.organization,
            display_name="Test Division",
            slug="test-division",
            audience_auth_group=self.group
        )
        self.category = Category.objects.create(id=25, display_name="Test Category")
        self.relation = Relation.objects.create(id=0, title="test", gender=GenderEnum.UNSPECIFIED.value)

        self.user = User.objects.create_user(username='testuser', password='12345')
        self.assembly = Assembly.objects.create(display_name="Test Assembly", slug='test-assembly', division=self.division, category=self.category)
        self.attendee = Attendee.objects.create(user=self.user, first_name="John", last_name="Doe", gender=GenderEnum.UNSPECIFIED.value, division=self.division)

    def test_create_registration(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
            infos={"price": "150.75", "donation": "85.00"}
        )
        assert registration.id is not None
        assert registration.assembly == self.assembly
        assert registration.registrant == self.attendee
        assert registration.infos == {"price": "150.75", "donation": "85.00"}

    def test_registration_str(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee
        )
        assert str(registration) == f"{self.attendee} {self.assembly}"

    def test_registration_default_values(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee
        )
        assert registration.infos == {}

    def test_update_registration(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
            infos={"price": "150.75", "donation": "85.00"}
        )
        registration.infos["credit"] = "35.50"
        registration.save()

        updated_registration = Registration.objects.get(id=registration.id)
        assert updated_registration.infos == {"price": "150.75", "donation": "85.00", "credit": "35.50"}

    def test_delete_registration(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee
        )
        registration_id = registration.id
        registration.delete()

        with pytest.raises(Registration.DoesNotExist):
            Registration.objects.get(id=registration_id)

    def test_serializer_create_without_registrant_for_adult(self):
        serializer = RegistrationSerializer(data={"assembly": self.assembly.id})
        assert serializer.is_valid(), serializer.errors
        registration = serializer.save()
        assert registration.assembly == self.assembly
        assert registration.registrant is None

    def test_serializer_put_without_registrant_preserves_existing_registrant(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
            infos={"price": "100"},
        )
        serializer = RegistrationSerializer(
            instance=registration,
            data={"assembly": self.assembly.id, "infos": {"price": "200"}},
        )
        assert serializer.is_valid(), serializer.errors
        assert "registrant" not in serializer.validated_data
        updated = serializer.save()
        updated.refresh_from_db()
        assert updated.registrant_id == self.attendee.id
        assert updated.infos == {"price": "200"}

    def test_serializer_explicit_null_clears_registrant(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
        )
        serializer = RegistrationSerializer(
            instance=registration,
            data={"assembly": self.assembly.id, "registrant": None},
        )
        assert serializer.is_valid(), serializer.errors
        updated = serializer.save()
        updated.refresh_from_db()
        assert updated.registrant is None

    def test_attending_serializer_update_without_registrant_preserves_existing_registrant(self):
        registration = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
        )
        attending = Attending.objects.create(
            attendee=self.attendee,
            registration=registration,
            category="primary",
        )
        serializer = AttendingMinimalSerializer(
            instance=attending,
            data={
                "category": "primary",
                "registration": {"assembly": self.assembly.id, "infos": {"credit": "10"}},
            },
        )
        assert serializer.is_valid(), serializer.errors
        serializer.save()
        registration.refresh_from_db()
        assert registration.registrant_id == self.attendee.id
        assert registration.infos == {"credit": "10"}

    def test_serializer_rejects_duplicate_assembly_and_registrant(self):
        existing = Registration.objects.create(
            assembly=self.assembly,
            registrant=self.attendee,
        )
        dup_serializer = RegistrationSerializer(
            data={"assembly": self.assembly.id, "registrant": str(self.attendee.id)}
        )
        assert not dup_serializer.is_valid()
        assert "non_field_errors" in dup_serializer.errors

        # Updating the existing registration itself is allowed
        self_update = RegistrationSerializer(
            instance=existing,
            data={"assembly": self.assembly.id, "registrant": str(self.attendee.id)},
        )
        assert self_update.is_valid(), self_update.errors

        # Soft-deleting allows creating a new active registration
        existing.delete()
        recreate = RegistrationSerializer(
            data={"assembly": self.assembly.id, "registrant": str(self.attendee.id)}
        )
        assert recreate.is_valid(), recreate.errors
