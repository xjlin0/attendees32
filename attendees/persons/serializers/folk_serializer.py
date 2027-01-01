from uuid import UUID

from django.db import transaction
from rest_framework import serializers

from attendees.persons.models import Attendee, Folk, FolkAttendee, Relation, Utility
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin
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


class FolkSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {"division": "organization"}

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

    def _members(self, attendee_ids):
        """The attendees of the ids sent, all of them in the requester's organization and visible to the requester."""
        from attendees.users.authorization.access import visible_attendees  # it imports the models of every app

        limited, organization = self.scoping_organization()
        user = getattr(self.context.get("request"), "user", None)
        if user is not None:
            attendees = visible_attendees(user)
        else:
            attendees = Attendee.objects.filter(division__organization=organization) if limited else Attendee.objects
        try:
            wanted = {str(UUID(str(attendee_id))) for attendee_id in attendee_ids}
        except ValueError:
            raise serializers.ValidationError({"attendees": "Not a list of attendee ids."})
        members = list(attendees.filter(pk__in=wanted))
        if len(members) != len(wanted):
            raise serializers.ValidationError({"attendees": "Some attendees do not exist."})
        return members

    def create(self, validated_data):
        """
        Create `Family` instance with its first members, given the validated data.
        """
        raw_data = self._kwargs.get("data", {})
        attendee_ids = raw_data.getlist("attendees") if hasattr(raw_data, "getlist") else raw_data.get("attendees") or []
        family_id = raw_data.get("id")
        self.refuse_taken_id(Folk, family_id)
        members = self._members(attendee_ids)
        if family_id:
            validated_data["id"] = family_id

        with transaction.atomic():
            folk = Folk.objects.create(**validated_data)
            if members:
                unspecified_role = Relation.objects.get(title="unspecified")
                for attendee in members:
                    FolkAttendee.objects.create(
                        attendee=attendee,
                        folk=folk,
                        role=unspecified_role,
                        start=Utility.now_with_timezone(),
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
