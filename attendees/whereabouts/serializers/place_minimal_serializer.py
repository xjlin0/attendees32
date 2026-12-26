from rest_framework import serializers

from attendees.whereabouts.models import Place


class PlaceMinimalSerializer(serializers.ModelSerializer):
    street = serializers.CharField(read_only=True)

    class Meta:
        model = Place
        fields = "__all__"
        validators = []
        # fields = [f.name for f in model._meta.fields if f.name not in ['is_removed']] + [
        #     'street',  # causing 'Object of type Address is not JSON serializable'
        # ]
        # use read_only_fields = ()

    def validate(self, attrs):
        attrs = super().validate(attrs)
        is_removed = attrs.get(
            "is_removed",
            self.instance.is_removed if self.instance is not None else False,
        )
        if not is_removed:
            unique_fields = ("organization", "content_type", "object_id", "address")
            lookup = {
                f: attrs.get(f, getattr(self.instance, f) if self.instance is not None else None)
                for f in unique_fields
            }
            if all(v is not None for v in lookup.values()):
                qs = Place.objects.filter(is_removed=False, **lookup)
                if self.instance is not None:
                    qs = qs.exclude(pk=self.instance.pk)
                if qs.exists():
                    raise serializers.ValidationError(
                        {
                            "non_field_errors": [
                                "The fields organization, content_type, object_id, address must make a unique set."
                            ]
                        }
                    )
        return attrs
