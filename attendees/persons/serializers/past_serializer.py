from rest_framework import serializers

from attendees.persons.models import Past
from attendees.utils.organization_scoped import OrganizationScopedSubjectMixin, SecretAudienceMixin


class PastSerializer(SecretAudienceMixin, OrganizationScopedSubjectMixin, serializers.ModelSerializer):
    class Meta:  # It is critical not to have organization in the fields, to let perform_create set it
        model = Past
        fields = (
            "id",
            "display_name",
            "category",
            "when",
            "finish",
            "infos",
            "content_type",
            "object_id",
        )

    def validate(self, attrs):
        from attendees.users.authorization.access import visible_attendees  # it imports the models of every app

        attrs = super().validate(attrs)
        user = getattr(self.context.get("request"), "user", None)
        if user is not None and {"content_type", "object_id"} & set(attrs):
            object_id = attrs.get("object_id", getattr(self.instance, "object_id", None))
            if not (
                user.can_see_all_organizational_meets_attendees()
                or visible_attendees(user).filter(pk=object_id).exists()
            ):
                raise serializers.ValidationError({"object_id": "The subject does not exist."})
        return attrs
