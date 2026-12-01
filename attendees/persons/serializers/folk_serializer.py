from rest_framework import serializers

from attendees.persons.models import Attendee, Folk, FolkAttendee, Relation, Utility
from attendees.whereabouts.serializers import PlaceSerializer
from attendees.whereabouts.serializers.place_serializer import PLACE_OWNERS_CACHE, owner_key, place_owners


class FolkListSerializer(serializers.ListSerializer):
    """With the folks' places prefetched: looks up the owners of every folk's places in one go."""

    def to_representation(self, data):
        items = data.all() if hasattr(data, "all") else data
        if isinstance(self.context, dict):
            places = [
                place
                for folk in items
                if "folkattendee_set" not in getattr(folk, "_prefetched_objects_cache", {})  # labelled in to_representation
                for place in getattr(folk, "_prefetched_objects_cache", {}).get("places", ())
            ]
            place_owners(places, self.context.setdefault(PLACE_OWNERS_CACHE, {}))
        return super().to_representation(items)


class FolkSerializer(serializers.ModelSerializer):
    places = PlaceSerializer(many=True, read_only=True)

    class Meta:
        model = Folk
        fields = "__all__"
        list_serializer_class = FolkListSerializer

    def to_representation(self, instance):
        """
        With the folk's current members prefetched (folkattendee_set, current ones only, in display order), its
        places are labelled with the first of them here. Otherwise PlaceSerializer looks the owners up, once per
        request for all places (place_owners).
        """
        prefetched = getattr(instance, "_prefetched_objects_cache", {})
        if "folkattendee_set" in prefetched:
            primary_id = None
            primary_name = None
            active_fas = instance.folkattendee_set.all()
            primary_fa = active_fas[0] if active_fas else None
            if primary_fa and primary_fa.attendee:
                att = primary_fa.attendee
                acronym = (
                    att.division.infos.get("acronym", "")
                    if att.division and isinstance(att.division.infos, dict)
                    else ""
                )
                name_orig = (
                    att.infos.get("names", {}).get("original", "")
                    if isinstance(att.infos, dict)
                    else ""
                )
                primary_name = f"{acronym} {name_orig}".strip()
                primary_id = str(primary_fa.attendee_id)

            target_places = prefetched["places"] if "places" in prefetched else instance.places.all()
            for place in target_places:
                if (
                    getattr(place, "__dict__", {}).get("target_attendee_id") is None
                    and owner_key(place)[0] == "folk"
                ):
                    place.target_attendee_id = primary_id or ""
                    place.target_attendee_name = primary_name or ""

        return super().to_representation(instance)

    def create(self, validated_data):
        """
        Create or update `Family` instance, given the validated data.
        """
        raw_data = self._kwargs.get("data", {})
        family_id = raw_data.get("id")

        folk, folk_created = Folk.objects.update_or_create(
            id=family_id,
            defaults=validated_data,
        )

        if folk_created:
            for attendee_id in raw_data.get("attendees", []):
                unspecified_role = Relation.objects.filter(title="unspecified").first
                attendee = Attendee.objects.get(pk=attendee_id)
                FolkAttendee.objects.update_or_create(
                    attendee=attendee,
                    folk=folk,
                    defaults={
                        "attendee": attendee,
                        "folk": folk,
                        "role": unspecified_role,
                        "start": Utility.now_with_timezone(),
                    },
                )

        return folk

    def update(self, instance, validated_data):
        """
        Update and return an existing `Family` instance, given the validated data.

        """

        obj, created = Folk.objects.update_or_create(
            id=instance.id,
            defaults=validated_data,
        )

        return obj
