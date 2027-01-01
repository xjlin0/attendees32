from rest_framework import serializers

from attendees.persons.models import Registration
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin


class RegistrationSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {
        "assembly": "division__organization",
        "registrant": "division__organization",
    }

    class Meta:
        model = Registration
        fields = "__all__"
        validators = []
        extra_kwargs = {
            "registrant": {"required": False, "allow_null": True},
        }

    def validate(self, attrs):
        attrs = super().validate(attrs)
        is_nested_create = (
            self.instance is None
            and self.parent is not None
            and getattr(self.parent, "instance", None) is None
        )
        if is_nested_create:
            # AttendingMinimalSerializer.create intentionally reuses an existing
            # registration via update_or_create(assembly=..., registrant=...).
            return attrs

        existing_reg = self.instance
        if (
            existing_reg is None
            and self.parent is not None
            and getattr(self.parent, "instance", None) is not None
        ):
            existing_reg = getattr(self.parent.instance, "registration", None)

        is_removed = attrs.get(
            "is_removed",
            existing_reg.is_removed if existing_reg is not None else False,
        )
        if not is_removed:
            assembly = attrs.get(
                "assembly",
                existing_reg.assembly if existing_reg is not None else None,
            )
            registrant = attrs.get(
                "registrant",
                existing_reg.registrant if existing_reg is not None else None,
            )
            if assembly is not None and registrant is not None:
                qs = Registration.objects.filter(
                    is_removed=False,
                    assembly=assembly,
                    registrant=registrant,
                )
                if existing_reg is not None:
                    qs = qs.exclude(pk=existing_reg.pk)
                if qs.exists():
                    raise serializers.ValidationError(
                        {
                            "non_field_errors": [
                                "The fields assembly, registrant must make a unique set."
                            ]
                        }
                    )
        return attrs
