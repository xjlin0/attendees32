import time

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed

from attendees.persons.serializers import AttendeeSerializer
from attendees.persons.services import AttendeeService
from attendees.users.authorization.access import assembly_of_division, visible_attendees


@method_decorator([login_required], name="dispatch")
class ApiAssemblyMeetAttendeesSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Team to be viewed.
    """

    serializer_class = AttendeeSerializer

    def get_queryset(self):
        assembly = assembly_of_division(
            self.request.user, self.kwargs["division_slug"], self.kwargs["assembly_slug"]
        )
        if assembly:
            return AttendeeService.by_assembly_meets(
                assembly=assembly,
                meet_slugs=self.request.query_params.getlist("meets[]", []),
            ).filter(pk__in=visible_attendees(self.request.user))  # with contacts

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_assembly_meet_attendees_viewset = ApiAssemblyMeetAttendeesSet
