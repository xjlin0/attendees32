from rest_framework import serializers


class SameOrganizationMixin:
    """
    Refuses references to another organization's records in what a caller writes.

    A queryset only scopes the record being changed. The related records named in
    the request body are looked up by primary key across every organization, so
    without this a caller can attach to, or move records into, somebody else's.

    ``organization_paths`` maps each field to the attribute path from the related
    record to its organization's id. The refusal reads exactly like DRF's own for
    a missing record, so it does not reveal which ids exist elsewhere.

    The caller comes from the serializer context's request (or an explicit
    ``user``). Without either, the serializer is being used by trusted server code.
    """

    organization_paths = {}

    def validate(self, attrs):
        attrs = super().validate(attrs)
        request = self.context.get("request")
        user = self.context.get("user") or getattr(request, "user", None)
        if user is None:
            return attrs

        organization_id = getattr(user, "organization_id", None)
        errors = {}
        for field, path in self.organization_paths.items():
            related = attrs.get(field)
            if related is None:
                continue
            owner_id = related
            for name in path.split("."):
                owner_id = getattr(owner_id, name)
            if organization_id is None or owner_id != organization_id:
                errors[field] = [f'Invalid pk "{related.pk}" - object does not exist.']
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


ATTENDANCE_ORGANIZATION_PATHS = {
    "gathering": "meet.assembly.division.organization_id",
    "attending": "attendee.division.organization_id",
    "character": "assembly.division.organization_id",
    "team": "meet.assembly.division.organization_id",
}
