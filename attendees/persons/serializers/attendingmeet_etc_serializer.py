from rest_framework import serializers

from attendees.persons.models import AttendingMeet
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin


class AttendingMeetEtcSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {
        "meet": "assembly__division__organization",
        "attending": "attendee__division__organization",
        "character": "assembly__division__organization",
        "team": "meet__assembly__division__organization",
    }

    meet__assembly = serializers.IntegerField(read_only=True, source='assembly')  # field name conversion for UI to group directly later
    meet__assembly__display_order = serializers.IntegerField(read_only=True)
    registrant_attendee_id = serializers.CharField(read_only=True)
    attendee_id = serializers.CharField(read_only=True)
    attending__registration__registrant__infos__names__original = serializers.CharField(read_only=True, source='register_name')
    attending__attendee = serializers.CharField(read_only=True, source='attendee_name')
    attending__attendee__infos__fixed__grade = serializers.CharField(read_only=True, source='attendee_grade')

    class Meta:
        model = AttendingMeet
        fields = "__all__"
        validators = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        is_removed = attrs.get(
            "is_removed",
            self.instance.is_removed if self.instance is not None else False,
        )
        if not is_removed:
            unique_fields = ("meet", "attending", "character", "team")
            lookup = {
                f: attrs.get(f, getattr(self.instance, f) if self.instance is not None else None)
                for f in unique_fields
            }
            if all(v is not None for v in lookup.values()):
                qs = AttendingMeet.objects.filter(is_removed=False, **lookup)
                if self.instance is not None:
                    qs = qs.exclude(pk=self.instance.pk)
                if qs.exists():
                    raise serializers.ValidationError(
                        {
                            "non_field_errors": [
                                "The fields meet, attending, character, team must make a unique set."
                            ]
                        }
                    )
        return attrs

    def create(self, validated_data):
        """
        Create `AttendingMeet` instance, given the validated data.
        """
        self.refuse_taken_id(AttendingMeet, self._kwargs["data"].get("id"))
        return AttendingMeet.objects.create(**validated_data)

    def update(self, instance, validated_data):
        """
        Update and return an existing `AttendingMeet` instance, given the validated data.

        """
        if (
            True
        ):  # need validations such as if the assembly matching meet, it's better to validate on UI first
            instance.meet = validated_data.get("meet", instance.meet)
            # instance.meet.assembly = validated_data.get('assembly', instance.meet.assembly)
            instance.meet.save()

        instance.attending = validated_data.get("attending", instance.attending)
        instance.start = validated_data.get("start", instance.start)
        instance.finish = validated_data.get("finish", instance.finish)
        instance.character = validated_data.get("character", instance.character)
        instance.category = validated_data.get("category", instance.category)
        instance.team = validated_data.get("team", instance.team)
        instance.infos = {**instance.infos, **validated_data.get("infos", {})}
        instance.save()

        if "team" in validated_data or "character" in validated_data:
            from attendees.occasions.models import Attendance
            from attendees.persons.models import Utility

            try:
                future_attendances = Attendance.objects.filter(
                    attending=instance.attending,
                    gathering__meet=instance.meet,
                    gathering__start__gte=Utility.now_with_timezone(),
                    is_removed=False,
                )
                update_fields = {}
                if "team" in validated_data:
                    update_fields["team"] = instance.team
                if "character" in validated_data:
                    update_fields["character"] = instance.character
                if update_fields:
                    future_attendances.update(**update_fields)
            except Exception:
                pass

        return instance
