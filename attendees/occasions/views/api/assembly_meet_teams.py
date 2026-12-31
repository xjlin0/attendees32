import time

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed

from attendees.occasions.serializers import TeamSerializer
from attendees.occasions.services import TeamService
from attendees.users.authorization.access import assembly_of_division


@method_decorator([login_required], name="dispatch")
class ApiAssemblyMeetTeamsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Team to be viewed.
    """

    serializer_class = TeamSerializer

    def get_queryset(self):
        assembly = assembly_of_division(
            self.request.user, self.kwargs["division_slug"], self.kwargs["assembly_slug"]
        )
        if assembly:
            return TeamService.by_assembly_meets(
                meet_slugs=self.request.query_params.getlist("meets[]", []),
                assembly=assembly,
            )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_assembly_meet_teams_viewset = ApiAssemblyMeetTeamsViewSet
