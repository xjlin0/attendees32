"""Keeps the ids a client sends inside the client's own organization."""
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers


class OrganizationScopedRelationsMixin:
    """
    For writable ModelSerializers: a foreign key named in `organization_scopes` only accepts rows of the requester's
    organization, others are refused as if they did not exist.

    `organization_scopes` maps the field name to the lookup path from the related model to its organization. The
    organization is that of context["request"].user, or context["organization"] for services without a request. A
    serializer used with neither (by the server's own code) is not limited.
    """

    organization_scopes = {}

    def scoping_organization(self):
        """(whether relations are limited, the organization they are limited to)"""
        context = self.context
        if context.get("organization"):
            return True, context["organization"]
        user = getattr(context.get("request"), "user", None)
        if user is None:
            return False, None
        return True, getattr(user, "organization", None)

    def get_fields(self):
        fields = super().get_fields()
        limited, organization = self.scoping_organization()
        if limited:
            for name, path in self.organization_scopes.items():
                field = fields.get(name)
                queryset = getattr(field, "queryset", None)
                if queryset is not None:
                    field.queryset = queryset.filter(**{path: organization.pk}) if organization else queryset.none()
        return fields

    def refuse_taken_id(self, model, pk):
        """For create(): an id the client chose must be free, or creating would overwrite whatever row holds it."""
        try:
            taken = bool(pk) and model._base_manager.filter(pk=pk).exists()
        except (TypeError, ValueError, DjangoValidationError):
            raise serializers.ValidationError({"id": "Not a valid id."})
        if taken:
            raise serializers.ValidationError({"id": f"This {model._meta.verbose_name} already exists."})


class OrganizationScopedSubjectMixin(OrganizationScopedRelationsMixin):
    """Also refuses a generic subject (content_type and object_id) of another organization."""

    def validate(self, attrs):
        attrs = super().validate(attrs)
        limited, organization = self.scoping_organization()
        if limited and ("content_type" in attrs or "object_id" in attrs):
            content_type = attrs.get("content_type", getattr(self.instance, "content_type", None))
            object_id = attrs.get("object_id", getattr(self.instance, "object_id", None))
            if not subject_belongs_to(organization, content_type, object_id):
                raise serializers.ValidationError({"object_id": "The subject does not exist."})
        return attrs


class SecretAudienceMixin:
    """
    infos.show_secret says who may read a record. Changing it takes the "Secret?" column of the menu settings, as the
    grids show it; for others it stays as it was, and an attempt to change it is refused.
    """

    SECRET_COLUMN = "api_attendee_folkattendee_secret_column"

    def validate(self, attrs):
        attrs = super().validate(attrs)
        user = getattr(self.context.get("request"), "user", None)
        infos = attrs.get("infos")
        if user is None or not isinstance(infos, dict) or self.SECRET_COLUMN in user.allowed_url_names():
            return attrs
        current = (getattr(self.instance, "infos", None) or {}).get("show_secret") or {}
        if "show_secret" not in infos:
            if current:  # infos are replaced whole, leaving it out would publish the record
                attrs["infos"] = {**infos, "show_secret": current}
        elif (infos["show_secret"] or {}) != current:
            raise serializers.ValidationError({"infos": "You do not have permission to change who sees it."})
        return attrs


def subject_belongs_to(organization, content_type, object_id):
    """Whether the attendee, folk or other subject of a generic relation is a row of the organization."""
    model = content_type.model_class() if content_type else None
    if model is None or not organization or not object_id:
        return False
    if model._meta.model_name == "organization":
        return str(organization.pk) == str(object_id)
    paths = {
        "attendee": "division__organization",
        "folk": "division__organization",
        "division": "organization",
        "campus": "organization",
        "property": "campus__organization",
        "suite": "property__campus__organization",
        "room": "suite__property__campus__organization",
    }
    path = paths.get(model._meta.model_name)
    try:
        return bool(path) and model._base_manager.filter(pk=object_id, **{path: organization}).exists()
    except (TypeError, ValueError, DjangoValidationError):
        return False
