from django.db import transaction
from PIL import Image
from rest_framework import serializers

from attendees.occasions.models import Attendance
from attendees.persons.models import Attendee, Utility
from attendees.utils.organization_scoped import OrganizationScopedRelationsMixin


#: A signature or photo; the roster's signatures are about 1% of it
MAX_FILE_BYTES = 3 * 1024 * 1024


class AttendanceEtcSerializer(OrganizationScopedRelationsMixin, serializers.ModelSerializer):
    organization_scopes = {
        "gathering": "meet__assembly__division__organization",
        "attending": "attendee__division__organization",
        "character": "assembly__division__organization",
        "team": "meet__assembly__division__organization",
    }

    gathering__meet__assembly = serializers.IntegerField(read_only=True, source='assembly')
    gathering__meet = serializers.IntegerField(read_only=True, source='meet')
    gathering__display_name = serializers.CharField(read_only=True, source='gathering_name')
    attendee_id = serializers.CharField(read_only=True)
    registrant_attendee_id = serializers.CharField(read_only=True)
    attending__attendee__infos__names__original = serializers.CharField(read_only=True, source='attending_name')
    photo = serializers.CharField(read_only=True)
    attending__attendee__infos__fixed__grade = serializers.CharField(read_only=True)
    attending__attendee__infos__fixed__food_pref = serializers.CharField(read_only=True)
    # file = serializers.FileField(use_url=True, allow_empty_file=True, allow_null=True)  # cause 400 or with local domain name
    file_path = serializers.SerializerMethodField(required=False, read_only=True)
    encoded_file = serializers.CharField(required=False, max_length=MAX_FILE_BYTES * 4 // 3 + 100)  # base64
    attending__attendee__first_name = serializers.CharField(read_only=True)
    attending__attendee__last_name = serializers.CharField(read_only=True)
    attending__attendee__first_name2 = serializers.CharField(read_only=True)
    attending__attendee__last_name2 = serializers.CharField(read_only=True)

    def validate(self, attrs):
        """
        meet.infos.signature_required_at: checking in ("check_in"), or being checked out ("check_out"), comes with a
        signature. Undoing it and other changes of the attendance don't need one.
        """
        attrs = super().validate(attrs)
        old = self.instance
        gathering = attrs.get("gathering") or getattr(old, "gathering", None)
        meet = getattr(gathering, "meet", None)
        required_at = (getattr(meet, "infos", None) or {}).get("signature_required_at")

        def reached(category, finish):
            attended = category is not None and category.pk == Attendee.ATTENDED_CATEGORY
            return attended and (required_at == "check_in" or (required_at == "check_out" and finish is not None))

        if reached(attrs.get("category", getattr(old, "category", None)), attrs.get("finish", getattr(old, "finish", None))):
            signed = attrs.get("encoded_file") or attrs.get("file")
            already = old is not None and reached(old.category, old.finish)
            removing = "file" in attrs and bool(old and old.file)
            if not signed and (removing or not already):
                raise serializers.ValidationError({"encoded_file": "A signature is required."})
        return attrs

    def validate_encoded_file(self, value):
        """Only an image, as the roster's signature pad sends it: "data:image/jpeg;base64,..."."""
        if not value:
            return value
        try:
            Image.open(Utility.base64_file(value, "signature")).verify()
        except Exception:  # Pillow raises whatever its decoders do
            raise serializers.ValidationError("Not an image.")
        return value

    def validate_file(self, value):
        if value and value.size > MAX_FILE_BYTES:
            raise serializers.ValidationError("The file is too large.")
        return value

    def get_file_path(self, obj):
        return obj.file.url if obj.file else ""

    class Meta:
        model = Attendance
        fields = "__all__"
        validators = []
        extra_kwargs = {
            "start": {"required": False, "allow_null": True},
            "finish": {"required": False, "allow_null": True},
        }

    def create(self, validated_data):
        """
        Create `Attendance` instance, given the validated data.
        """
        self.refuse_taken_id(Attendance, self._kwargs["data"].get("id"))
        return Attendance.objects.create(**validated_data)

    def update(self, instance, validated_data):
        """
        Update and return an existing `AttendingMeet` instance, given the validated data.

        """
        # if (
        #     True
        # ):  # need validations such as if the assembly matching meet, it's better to validate on UI first
            # instance.meet = validated_data.get("meet", instance.meet)
            # instance.meet.assembly = validated_data.get('assembly', instance.meet.assembly)
            # instance.meet.save()
        instance.gathering = validated_data.get("gathering", instance.gathering)
        instance.attending = validated_data.get("attending", instance.attending)
        instance.start = validated_data.get("start", instance.start)
        instance.finish = validated_data.get("finish", instance.finish)
        instance.character = validated_data.get("character", instance.character)
        instance.category = validated_data.get("category", instance.category)
        instance.team = validated_data.get("team", instance.team)
        instance.infos = {**instance.infos, **validated_data.get("infos", {})}

        if "file" in validated_data:
            instance.file = validated_data.get("file")  # may set it to null but preserve file for audit

        encoded_file = validated_data.get('encoded_file')

        if encoded_file:  # user signature always overwrites existing file
            file_name = f"{instance.id}_{Utility.now_with_timezone().strftime('%s')}.jpg"
            replaced, storage = instance.file.name, instance.file.storage
            instance.file.save(file_name, Utility.base64_file(encoded_file, file_name), save=True)
            if replaced and replaced != instance.file.name:
                transaction.on_commit(lambda: self.delete_unused(storage, replaced))

        instance.save()
        return instance

    @staticmethod
    def delete_unused(storage, name):
        if not Attendance.objects.filter(file=name).exists():
            storage.delete(name)
