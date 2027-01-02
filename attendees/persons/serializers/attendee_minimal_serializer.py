from pathlib import Path

from django.db.models import Prefetch
from rest_framework import serializers

from attendees.persons.models import Attendee, FolkAttendee
from attendees.persons.serializers import FolkAttendeeSerializer
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin
from attendees.whereabouts.models import Place
from attendees.whereabouts.serializers import PlaceSerializer
from attendees.whereabouts.serializers.place_serializer import PLACE_OWNERS_CACHE, place_owners


def places_with_addresses():
    """Places as PlaceSerializer renders them: with the address, its locality and state in the same query."""
    return Place.objects.select_related("address__locality__state")


def _prefetched(obj, name):
    return getattr(obj, "_prefetched_objects_cache", {}).get(name, ())


class AttendeeMinimalListSerializer(serializers.ListSerializer):
    """With AttendeeMinimalSerializer.prefetch: looks up the owners of every place on the page in one go."""

    def to_representation(self, data):
        items = data.all() if hasattr(data, "all") else data
        if isinstance(self.context, dict):
            places = []
            for attendee in items:
                places.extend(_prefetched(attendee, "places"))
                for membership in _prefetched(attendee, "folkattendee_set"):
                    places.extend(_prefetched(membership.folk, "places"))
            place_owners(places, self.context.setdefault(PLACE_OWNERS_CACHE, {}))
        return super().to_representation(items)


class AttendeeMinimalSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {"division": "organization"}

    places = PlaceSerializer(many=True, read_only=True)
    folkattendee_set = FolkAttendeeSerializer(read_only=True, many=True)
    photo = serializers.ImageField(
        use_url=True, required=False
    )  # trying DevExtreme dxFileUploader https://supportcenter.devexpress.com/ticket/details/t404408
    photo_path = serializers.SerializerMethodField(required=False, read_only=True)
    attendingmeets = serializers.JSONField(read_only=True)
    folkcities = serializers.JSONField(read_only=True)
    visitor_since = serializers.CharField(read_only=True)
    user = serializers.PrimaryKeyRelatedField(
        many=False, read_only=True
    )  # For MVP, Admin UI can handle this use case. Todo: when non admins start to use app, admin need to edit this on UI
    organization_slug = serializers.CharField(read_only=True)
    is_removed = serializers.BooleanField(read_only=True)
    merged_into = serializers.PrimaryKeyRelatedField(read_only=True)

    def get_photo_path(self, obj):
        return obj.photo.url if obj.photo else ""

    @staticmethod
    def prefetch(queryset):
        """
        What this serializer reads of each attendee beyond its own row, fetched for the whole queryset at once:
        its places and its folk memberships with each folk, the folk's places and members (FolkAttendeeSerializer
        nests FolkSerializer). Without it every attendee costs about fifteen queries.

        Memberships tied on display order come in id order, as they come from the database without a prefetch.
        """
        return queryset.prefetch_related(
            Prefetch("places", queryset=places_with_addresses()),
            Prefetch(
                "folkattendee_set",
                queryset=FolkAttendee.objects.select_related("folk").order_by("display_order", "id"),
            ),
            Prefetch("folkattendee_set__folk__places", queryset=places_with_addresses()),
            "folkattendee_set__folk__attendees",
        )

    class Meta:
        model = Attendee
        list_serializer_class = AttendeeMinimalListSerializer
        # fields = '__all__'
        fields = [
            f.name for f in model._meta.fields
        ] + [
            "organization_slug",
            "attendingmeets",
            # 'display_label',
            # 'division_label',
            # 'parents_notifiers_names',
            "folkattendee_set",
            "folkcities",
            "visitor_since",
            "photo_path",
            # 'caregiver_email_addresses',
            "places",
        ]

    def create(self, validated_data):
        """
        Create and return a new `Attendee` instance, given the validated data.
        """

        return Attendee.objects.create(**validated_data)

    def update(self, instance, validated_data):
        """
        Update and return an existing `AttendingMeet` instance, given the validated data.

        """
        kwargs_data = self._kwargs.get("data", {}) if (hasattr(self, "_kwargs") and isinstance(self._kwargs, dict)) else {}
        deleting_photo = kwargs_data.get("photo-clear", None) if isinstance(kwargs_data, dict) else None

        if instance:
            if deleting_photo or validated_data.get("photo", None):
                old_photo = instance.photo
                if old_photo:
                    old_file = Path(old_photo.path)
                    old_file.unlink(missing_ok=True)
                if deleting_photo:
                    validated_data["photo"] = None

            if "infos" in validated_data and isinstance(instance.infos, dict) and isinstance(validated_data["infos"], dict):
                merged_infos = dict(instance.infos)
                for k, v in validated_data["infos"].items():
                    if isinstance(v, dict) and isinstance(merged_infos.get(k), dict):
                        merged_infos[k] = {**merged_infos[k], **v}
                    else:
                        merged_infos[k] = v
                validated_data["infos"] = merged_infos

            obj, created = Attendee.objects.update_or_create(
                id=instance.id,
                defaults=validated_data,
            )

        return obj
