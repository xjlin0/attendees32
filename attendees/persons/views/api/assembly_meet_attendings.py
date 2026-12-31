import time

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed

from attendees.persons.serializers import AttendingSerializer
from attendees.persons.services import AttendingService
from attendees.users.authorization.access import assembly_of_division, visible_attendees


@method_decorator([login_required], name="dispatch")
class ApiAssemblyMeetAttendingsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Attending to be viewed. Filtered by assembly, meet & characters
    """

    serializer_class = AttendingSerializer

    def get_queryset(self):
        assembly = assembly_of_division(
            self.request.user, self.kwargs["division_slug"], self.kwargs["assembly_slug"]
        )
        if assembly:
            return AttendingService.by_assembly_meet_characters(
                assembly=assembly,
                meet_slugs=self.request.query_params.getlist("meets[]", []),
                character_slugs=self.request.query_params.getlist("characters[]", []),
            ).filter(attendee__in=visible_attendees(self.request.user))  # nested with contacts

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_assembly_meet_attendings_viewset = ApiAssemblyMeetAttendingsViewSet
