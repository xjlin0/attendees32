from rest_framework import serializers
from rest_framework.validators import UniqueTogetherValidator

from attendees.occasions.models import Gathering


class GatheringSerializer(serializers.ModelSerializer):
    site = serializers.CharField(read_only=True)
    gathering_label = serializers.CharField(read_only=True)

    class Meta:
        model = Gathering
        fields = [
            f.name for f in model._meta.fields if f.name not in ["is_removed"]
        ] + [
            "gathering_label",
            "site",
        ]
        extra_kwargs = {
            "site_id": {"default": "0"},
        }
        validators = [
            UniqueTogetherValidator(
                queryset=Gathering.objects.filter(is_removed=False),
                fields=["meet", "site_type", "site_id", "start"],
            )
        ]

    def create(self, validated_data):
        obj, created = Gathering.objects.update_or_create(
            id=None,
            defaults=validated_data,
        )

        return obj

    def update(self, instance, validated_data):
        """
        Update and return an existing `Gathering` instance, given the validated data.

        """
        obj, created = Gathering.objects.update_or_create(
            id=instance.id,
            defaults=validated_data,
        )

        return obj
