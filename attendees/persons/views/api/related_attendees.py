import ast
import json

from django.contrib.auth.decorators import login_required
from django.db.models import QuerySet
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.viewsets import ReadOnlyModelViewSet

from attendees.persons.models import Attendee
from attendees.persons.serializers import AttendeeMinimalSerializer
from attendees.persons.services import AttendeeService
from attendees.users.authorization.route_guard import SpyGuard


class AttendeeLookupSerializer(serializers.ModelSerializer):
    """What a lookup of attendees shows (the attendee page's family grids): rendered as AttendeeMinimalSerializer does."""

    class Meta:
        model = Attendee
        fields = ["id", "gender", "infos", "division", "deathday"]
        read_only_fields = fields


@method_decorator([login_required], name='dispatch')
class ApiRelatedAttendeesViewSet(SpyGuard, ReadOnlyModelViewSet):  # from GenericAPIView
    """
    API endpoint that allows single attendee to be viewed.

    `?fields=lookup` answers reads with only what a lookup shows (AttendeeLookupSerializer) instead of each attendee
    with their families and places, which a lookup of 30 attendees does not use and costs most of the request.
    """

    serializer_class = AttendeeMinimalSerializer

    def wants_lookup(self):
        return self.request.method == "GET" and self.request.query_params.get("fields") == "lookup"

    def get_serializer_class(self):
        return AttendeeLookupSerializer if self.wants_lookup() else super().get_serializer_class()

    def get_queryset(self):
        """
        Return all related attendees by the attendee id in headers (key: X-TARGET-ATTENDEE-ID)
        When passing any attendee id as pk, it will return that attendee if current user is admin,
        but if the current user is NOT admin, it will only return that attendee only if the requested
        attendee were related.

        """
        current_user = (
            self.request.user
        )  # Todo 20210523: guard this API so only admin or scheduler can call it.
        target_attendee = get_object_or_404(
            Attendee, pk=self.request.META.get("HTTP_X_TARGET_ATTENDEE_ID")
        )
        querying_attendee_id = self.kwargs.get("pk")
        # priority = self.request.query_params.get('priority')
        filters_list_string = self.request.query_params.get("filter", "[]")
        try:
            filters_list = json.loads(filters_list_string)
        except (ValueError, TypeError):
            try:
                filters_list = ast.literal_eval(filters_list_string)
            except (ValueError, SyntaxError, TypeError, MemoryError):
                raise ValidationError({"filter": "Invalid filter expression."})
        if not isinstance(filters_list, list):
            raise ValidationError({"filter": "Filter must be a list."})

        related = AttendeeService.find_related_ones(
            current_user=current_user,
            target_attendee=target_attendee,
            querying_attendee_id=querying_attendee_id,
            filters_list=filters_list,
            # priority=priority,
        )
        if isinstance(related, QuerySet) and not self.wants_lookup():
            return AttendeeMinimalSerializer.prefetch(related)
        return related


api_related_attendees_viewset = ApiRelatedAttendeesViewSet
