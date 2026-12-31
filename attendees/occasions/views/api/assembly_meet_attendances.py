import time

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed

from attendees.occasions.serializers import AttendanceSerializer
from attendees.occasions.services import AttendanceService
from attendees.users.authorization.access import assembly_of_division


@method_decorator([login_required], name="dispatch")
class ApiAssemblyMeetAttendancesViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Attendances to be viewed.
    """

    serializer_class = AttendanceSerializer

    def get_queryset(self):
        assembly = assembly_of_division(
            self.request.user, self.kwargs["division_slug"], self.kwargs["assembly_slug"]
        )
        if assembly:
            return AttendanceService.by_assembly_meets_characters_gathering_intervals(
                assembly=assembly,
                meet_slugs=self.request.query_params.getlist("meets[]", []),
                gathering_start=self.request.query_params.get("start", None),
                gathering_finish=self.request.query_params.get("finish", None),
                character_slugs=self.request.query_params.getlist("characters[]", []),
            )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_assembly_meet_attendances_viewset = ApiAssemblyMeetAttendancesViewSet
