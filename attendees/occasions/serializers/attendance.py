from rest_framework import serializers
from rest_framework.validators import UniqueTogetherValidator

from attendees.occasions.models import Attendance


class AttendanceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attendance
        fields = [
            f.name for f in model._meta.fields if f.name not in ["is_removed"]
        ] + ["attendance_label"]
        extra_kwargs = {
            "start": {"default": None},
            "team": {"default": None},
        }
        validators = [
            UniqueTogetherValidator(
                queryset=Attendance.objects.filter(is_removed=False),
                fields=["gathering", "attending", "character", "team", "start"],
            )
        ]
