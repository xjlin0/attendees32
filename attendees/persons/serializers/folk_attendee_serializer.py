from rest_framework import serializers

from attendees.persons.models import Folk, FolkAttendee
from attendees.persons.serializers import FolkSerializer
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin, SecretAudienceMixin


class FolkField(serializers.PrimaryKeyRelatedField):
    """
    Written as a folk id, read back as the nested folk.

    Every writer (the attendee page's family grid, API clients) names the folk
    by id, while readers take folk.display_name and folk.category straight off
    each row, so the field is a plain primary key on the way in and the
    FolkSerializer's output on the way out.
    """

    def use_pk_only_optimization(self):
        return False

    def to_representation(self, value):
        # One FolkSerializer for every row this field renders: building a ModelSerializer introspects the model
        # each time, which cost more than rendering the folk once a list had a few dozen rows.
        serializer = getattr(self, "_folk_serializer", None)
        if serializer is None:
            serializer = self._folk_serializer = FolkSerializer(context=self.context)
        return serializer.to_representation(value)


class FolkAttendeeSerializer(SecretAudienceMixin, OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {
        "folk": "division__organization",
        "attendee": "division__organization",
    }

    folk = FolkField(queryset=Folk.objects.all())
    file_path = serializers.SerializerMethodField(required=False, read_only=True)

    class Meta:
        model = FolkAttendee
        fields = "__all__"

    def validate(self, attrs):
        """
        Members only put attendees they may see into families of the attendee they are editing. Otherwise anybody
        could join another family, or make somebody a relative, by sending their ids.
        """
        from attendees.users.authorization.access import visible_attendees  # it imports the models of every app

        attrs = super().validate(attrs)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or user.can_see_all_organizational_meets_attendees():
            return attrs
        attendee, folk = attrs.get("attendee"), attrs.get("folk")
        if attendee and not visible_attendees(user).filter(pk=attendee.pk).exists():
            raise serializers.ValidationError({"attendee": "The attendee does not exist."})
        if folk:
            members = FolkAttendee.objects.filter(folk=folk, is_removed=False)
            target_id = request.META.get("HTTP_X_TARGET_ATTENDEE_ID")
            if members.exists() and not members.filter(attendee_id=target_id).exists():
                raise serializers.ValidationError({"folk": "The folk does not exist."})
        return attrs

    def get_file_path(self, obj):
        return obj.file.url if obj.file else ""
