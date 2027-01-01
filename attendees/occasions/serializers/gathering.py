from rest_framework import serializers

from attendees.occasions.models import Gathering
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin


class GatheringSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {"meet": "assembly__division__organization"}

    site = serializers.CharField(read_only=True)
    gathering_label = serializers.CharField(read_only=True)

    class Meta:
        model = Gathering
        fields = [
            f.name for f in model._meta.fields if f.name not in ["is_removed"]
        ] + [
            "gathering_label",
            "site",
        ]
        validators = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        meet = attrs.get("meet", self.instance.meet if self.instance is not None else None)
        site_type = attrs.get("site_type", self.instance.site_type if self.instance is not None else None)
        site_id = attrs.get("site_id", self.instance.site_id if self.instance is not None else "0")
        start = attrs.get("start", self.instance.start if self.instance is not None else None)
        if meet is not None and site_type is not None and site_id is not None and start is not None:
            qs = Gathering.objects.filter(
                is_removed=False,
                meet=meet,
                site_type=site_type,
                site_id=site_id,
                start=start,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {
                        "non_field_errors": [
                            "The fields meet, site_type, site_id, start must make a unique set."
                        ]
                    }
                )
        return attrs

    def create(self, validated_data):
        obj, created = Gathering.objects.update_or_create(
            id=None,
            defaults=validated_data,
        )

        return obj

    def update(self, instance, validated_data):
        """
        Update and return an existing `Gathering` instance, given the validated data.

        """
        obj, created = Gathering.objects.update_or_create(
            id=instance.id,
            defaults=validated_data,
        )

        return obj
