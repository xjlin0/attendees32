import uuid

from address.models import Address, Locality, State, to_python as address_to_python
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q
from rest_framework import serializers

from attendees.persons.models import Attendee, FolkAttendee, Utility
from attendees.utils.organization_scoped import OrganizationScopedSubjectMixin
from attendees.whereabouts.models import Place
from attendees.whereabouts.serializers import AddressSerializer

#: Key in a serializer's context under which place owners are kept for the request.
PLACE_OWNERS_CACHE = "_place_owners"


def owner_key(place):
    """(model name, object id) of the place's subject, without a query per place."""
    content_type_id = place.__dict__.get("content_type_id")
    if isinstance(content_type_id, int):  # get_for_id is served from ContentType's own cache: no query per place
        return ContentType.objects.get_for_id(content_type_id).model, place.object_id
    return place.content_type.model, place.object_id


def _attendee_label(attendee):
    division = attendee.division
    acronym = division.infos.get('acronym', '') if division and isinstance(division.infos, dict) else ''
    name_orig = attendee.infos.get('names', {}).get('original', '') if isinstance(attendee.infos, dict) else ''
    return f"{acronym} {name_orig}".strip()


def place_owners(places, cache):
    """
    Fill `cache` with (attendee id, attendee name) for each place's subject, two queries at most for any number of
    places:

    - an attendee's place belongs to that attendee (id even if the attendee is gone, name only if not removed);
    - a folk's place belongs to its current member with the lowest display order (neither if there is none);
    - any other place to nobody.

    Places already in `cache` are not looked up again.
    """
    wanted = {}
    for place in places:
        key = owner_key(place)
        if key not in cache:
            wanted.setdefault(key[0], set()).add(key[1])
    for model in list(wanted):
        if model not in ("attendee", "folk"):
            for object_id in wanted.pop(model):
                cache[(model, object_id)] = (None, None)

    attendee_ids = wanted.get("attendee", set())
    if attendee_ids:
        valid = {}
        for object_id in attendee_ids:
            cache[("attendee", object_id)] = (str(object_id), None)
            try:
                valid[uuid.UUID(str(object_id))] = object_id
            except ValueError:
                pass
        if valid:
            for attendee in Attendee.objects.select_related('division').filter(pk__in=list(valid), is_removed=False):
                object_id = valid[attendee.pk]
                cache[("attendee", object_id)] = (str(object_id), _attendee_label(attendee))

    folk_ids = wanted.get("folk", set())
    if folk_ids:
        valid = {}
        for object_id in folk_ids:
            cache[("folk", object_id)] = (None, None)
            try:
                valid[uuid.UUID(str(object_id))] = object_id
            except ValueError:
                pass
        if valid:
            now_date = Utility.now_with_timezone().date()
            members = FolkAttendee.objects.select_related('attendee', 'attendee__division').filter(
                Q(finish__isnull=True) | Q(finish__gte=now_date),
                folk_id__in=list(valid),
                is_removed=False,
                attendee__is_removed=False,
            ).order_by('folk_id', 'display_order').distinct('folk_id')  # each folk's first member
            for member in members:
                cache[("folk", valid[member.folk_id])] = (str(member.attendee_id), _attendee_label(member.attendee))


class PlaceListSerializer(serializers.ListSerializer):
    """Looks up the owners of the whole list's places in one go before rendering them."""

    def to_representation(self, data):
        items = data.all() if hasattr(data, "all") else data
        if isinstance(self.context, dict):
            place_owners(
                [p for p in items if "target_attendee_id" not in p.__dict__ or "target_attendee_name" not in p.__dict__],
                self.context.setdefault(PLACE_OWNERS_CACHE, {}),
            )
        return super().to_representation(items)


class PlaceSerializer(OrganizationScopedSubjectMixin, serializers.ModelSerializer):
    """
    Generic relation: https://www.django-rest-framework.org/api-guide/relations/#generic-relationships
    """

    organization_scopes = {"organization": "pk"}

    street = serializers.CharField(read_only=True)
    address = AddressSerializer(required=False)
    distance = serializers.SerializerMethodField()
    attendee_id = serializers.SerializerMethodField()
    attendee_name = serializers.SerializerMethodField()

    class Meta:
        model = Place
        list_serializer_class = PlaceListSerializer
        # fields = '__all__'
        fields = [
            f.name for f in model._meta.fields if f.name not in ["is_removed"]
        ] + [
            "street",
            "address",
            "distance",
            "attendee_id",
            "attendee_name",
        ]

    def get_distance(self, obj):
        if hasattr(obj, 'distance_miles') and obj.distance_miles is not None:
            direction = ""
            if hasattr(obj, 'azimuth') and obj.azimuth is not None:
                import math
                degrees = math.degrees(obj.azimuth)
                dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
                ix = round(degrees / 45) % 8
                direction = f" {dirs[ix]}"
            return f"{obj.distance_miles:.1f} miles{direction}"
        return None

    def get_attendee_id(self, obj):
        target_id = getattr(obj, '__dict__', {}).get('target_attendee_id')
        if target_id is not None:
            return str(target_id) if target_id else None
        return self._owner(obj)[0]

    def get_attendee_name(self, obj):
        target_name = getattr(obj, '__dict__', {}).get('target_attendee_name')
        if target_name is not None:
            return target_name if target_name else None
        return self._owner(obj)[1]

    def _owner(self, obj):
        """The (attendee id, attendee name) a place belongs to, looked up once per request (see place_owners)."""
        cache = self.context.setdefault(PLACE_OWNERS_CACHE, {}) if isinstance(self.context, dict) else {}
        key = owner_key(obj)
        if key not in cache:
            place_owners([obj], cache)
        return cache.get(key, (None, None))

    def _get_subject_name(self, validated_data, instance=None):
        ct = validated_data.get('content_type')
        if not ct and instance:
            ct = instance.content_type

        obj_id = validated_data.get('object_id')
        if not obj_id and instance:
            obj_id = instance.object_id

        if not ct or not obj_id:
            return ""

        if ct.model == 'attendee':
            from attendees.persons.models import Attendee
            attendee = Attendee.objects.filter(pk=obj_id).first()
            if attendee and attendee.infos and 'names' in attendee.infos and 'original' in attendee.infos['names']:
                return attendee.infos['names']['original']
        elif ct.model == 'folk':
            from attendees.persons.models import Folk
            folk = Folk.objects.filter(pk=obj_id).first()
            if folk:
                return folk.display_name

        return ""

    def _usable_addresses(self):
        """Addresses the requester may link to or edit: not those only other organizations' places are at."""
        limited, organization = self.scoping_organization()
        if not limited:
            return Address.objects.all()
        own = Place.objects.filter(organization=organization, address__isnull=False).values("address_id")
        others = Place.objects.exclude(organization=organization).filter(address__isnull=False).values("address_id")
        return Address.objects.filter(Q(pk__in=own) | ~Q(pk__in=others))

    def _handle_address_update_or_fork(self, place_data, validated_data, instance=None, is_update=False):
        address_data = place_data.get("address")
        if not address_data:
            return None

        address_id = address_data.get("id")

        # 1. Resolve locality safely
        new_city = address_data.get("city")
        new_zip = address_data.get("postal_code")
        state_id = address_data.get("state_id")

        locality = None
        if state_id:
            new_state = State.objects.filter(pk=state_id).first()
            if new_state and new_city:
                locality, _ = Locality.objects.update_or_create(
                    name=new_city,
                    postal_code=new_zip,
                    state=new_state,
                    defaults={
                        "name": new_city,
                        "postal_code": new_zip,
                        "state": new_state,
                    },
                )

        # 2. Extract valid address fields
        clean_address_data = {}
        valid_fields = ['street_number', 'route', 'extra', 'name', 'type', 'hash', 'raw', 'formatted', 'latitude', 'longitude']
        for field in valid_fields:
            if field in address_data:
                clean_address_data[field] = address_data[field]
        if locality:
            clean_address_data["locality"] = locality

        place_display_name = validated_data.get("display_name") or place_data.get("display_name")
        if not place_display_name and instance:
            place_display_name = instance.display_name
        if not place_display_name:
            place_display_name = "main"

        subject_name = self._get_subject_name(validated_data, instance)

        generated_name = f"{subject_name} {place_display_name} address".strip()
        if generated_name:
            clean_address_data["name"] = generated_name[:40]

        # 3. If address_id is provided, decide Mutate vs Fork
        if address_id:
            old_address = self._usable_addresses().filter(id=address_id).first()


            if old_address:
                # Compare fields to see if anything actually changed
                is_different = False
                for k, v in clean_address_data.items():
                    if getattr(old_address, k) != v:
                        is_different = True
                        break

                if not is_different:
                    return old_address  # No changes, return the existing one safely

                # If any physical location component changed, reset GPS coordinates to trigger re-geocoding
                location_fields = ['street_number', 'route', 'extra', 'locality', 'raw', 'formatted']
                location_changed = any(
                    k in clean_address_data and getattr(old_address, k) != clean_address_data[k]
                    for k in location_fields
                )
                if location_changed:
                    clean_address_data['latitude'] = None
                    clean_address_data['longitude'] = None

                # Changes detected!
                if is_update:
                    usage_count = Place.objects.filter(address=old_address).count()
                    if usage_count <= 1:
                        # Safe to mutate
                        for k, v in clean_address_data.items():
                            setattr(old_address, k, v)
                        old_address.save()
                        return old_address

        # 4. Fork / Create new address
        # Remove any empty/None fields for a cleaner get_or_create/filter
        search_kwargs = {k: v for k, v in clean_address_data.items() if v is not None}

        # We can't rely on getting an exact match for float lat/long sometimes, 
        # but for simplicity, we just create a new one.
        # Alternatively, try to find an existing one first to deduplicate
        if search_kwargs:
            existing_address = Address.objects.filter(**search_kwargs).first()
            if existing_address:
                return existing_address

        return Address.objects.create(**clean_address_data)

    def _validate_unique_place(self, organization, content_type, object_id, address, instance_id=None):
        if organization is None or content_type is None or not object_id or address is None:
            return
        qs = Place.objects.filter(
            is_removed=False,
            organization=organization,
            content_type=content_type,
            object_id=object_id,
            address=address,
        )
        if instance_id is not None:
            qs = qs.exclude(pk=instance_id)
        if qs.exists():
            raise serializers.ValidationError(
                {
                    "non_field_errors": [
                        "The fields organization, content_type, object_id, address must make a unique set."
                    ]
                }
            )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        place_data = self.initial_data if isinstance(self.initial_data, dict) else {}
        address_data = place_data.get("address")
        if isinstance(address_data, dict) and address_data.get("id"):
            organization = attrs.get("organization") or (self.instance.organization if self.instance else None)
            content_type = attrs.get("content_type") or (self.instance.content_type if self.instance else None)
            object_id = attrs.get("object_id") or (self.instance.object_id if self.instance else None)
            existing_address = self._usable_addresses().filter(pk=address_data.get("id")).first()
            if existing_address is not None:
                check_fields = ("street_number", "route", "extra", "raw", "formatted")
                unchanged = all(
                    getattr(existing_address, f) == address_data[f]
                    for f in check_fields
                    if f in address_data
                )
                if unchanged:
                    self._validate_unique_place(
                        organization=organization,
                        content_type=content_type,
                        object_id=object_id,
                        address=existing_address,
                        instance_id=self.instance.id if self.instance else None,
                    )
        return attrs

    def create(self, validated_data):
        """
        Create or update `Place` instance, given the validated data.
        """
        place_data = self._kwargs.get("data", {})
        place_id = place_data.get("id")
        self.refuse_taken_id(Place, place_id)
        address_data = place_data.get("address")

        if address_data:
            if "new_address" in address_data:
                # Bypass DRF model validations
                new_address_data = address_data.get("new_address", {})
                if "address" in validated_data:
                    del validated_data["address"]
                resolved_address = address_to_python(new_address_data)
                self._validate_unique_place(
                    organization=validated_data.get("organization"),
                    content_type=validated_data.get("content_type"),
                    object_id=validated_data.get("object_id"),
                    address=resolved_address,
                    instance_id=place_id,
                )
                place, _ = Place.objects.update_or_create(
                    id=place_id,
                    defaults=validated_data,
                )
                place.address = resolved_address
                place.save()
                return place
            else:
                address = self._handle_address_update_or_fork(place_data, validated_data, is_update=False)
                validated_data["address"] = address

        self._validate_unique_place(
            organization=validated_data.get("organization"),
            content_type=validated_data.get("content_type"),
            object_id=validated_data.get("object_id"),
            address=validated_data.get("address"),
            instance_id=place_id,
        )

        place, _ = Place.objects.update_or_create(
            id=place_id,
            defaults=validated_data,
        )

        return place

    def update(self, instance, validated_data):
        """
        Update and return an existing `Place` instance, given the validated data.
        """
        place_data = self._kwargs.get("data", {})
        address_data = place_data.get("address")

        if address_data:
            if "new_address" in address_data:
                # Bypass DRF model validations
                new_address_data = address_data.get("new_address", {})
                if "address" in validated_data:
                    del validated_data["address"]
                resolved_address = address_to_python(new_address_data)
                self._validate_unique_place(
                    organization=validated_data.get("organization", instance.organization),
                    content_type=validated_data.get("content_type", instance.content_type),
                    object_id=validated_data.get("object_id", instance.object_id),
                    address=resolved_address,
                    instance_id=instance.id,
                )
                place, _ = Place.objects.update_or_create(
                    id=instance.id,
                    defaults=validated_data,
                )
                place.address = resolved_address
                place.save()
                return place
            else:
                address = self._handle_address_update_or_fork(place_data, validated_data, instance=instance, is_update=True)
                validated_data["address"] = address

        self._validate_unique_place(
            organization=validated_data.get("organization", instance.organization),
            content_type=validated_data.get("content_type", instance.content_type),
            object_id=validated_data.get("object_id", instance.object_id),
            address=validated_data.get("address", instance.address),
            instance_id=instance.id,
        )

        place, _ = Place.objects.update_or_create(
            id=instance.id,
            defaults=validated_data,
        )

        return place
