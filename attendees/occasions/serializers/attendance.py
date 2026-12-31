from rest_framework import serializers

from attendees.occasions.models import Attendance
from attendees.occasions.serializers.same_organization import (
    ATTENDANCE_ORGANIZATION_PATHS,
    SameOrganizationMixin,
)


class AttendanceSerializer(SameOrganizationMixin, serializers.ModelSerializer):
    organization_paths = ATTENDANCE_ORGANIZATION_PATHS

    class Meta:
        model = Attendance
        fields = [
            f.name for f in model._meta.fields if f.name not in ["is_removed"]
        ] + ["attendance_label"]
        validators = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        unique_fields = ("gathering", "attending", "character", "team", "start")
        lookup = {
            f: attrs.get(f, getattr(self.instance, f) if self.instance is not None else None)
            for f in unique_fields
        }
        if all(v is not None for v in lookup.values()):
            qs = Attendance.objects.filter(is_removed=False, **lookup)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {
                        "non_field_errors": [
                            "The fields gathering, attending, character, team, start must make a unique set."
                        ]
                    }
                )
        return attrs
