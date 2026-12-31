import time

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed

from attendees.occasions.serializers import CharacterSerializer
from attendees.occasions.services import CharacterService
from attendees.users.authorization.access import assembly_of_division


@method_decorator([login_required], name="dispatch")
class ApiAssemblyMeetCharactersViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Character to be viewed.
    """

    serializer_class = CharacterSerializer

    def get_queryset(self):
        assembly = assembly_of_division(
            self.request.user, self.kwargs["division_slug"], self.kwargs["assembly_slug"]
        )
        if assembly:
            return CharacterService.by_assembly_meets(
                assembly=assembly,
                meet_slugs=self.request.query_params.getlist("meets[]", []),
            )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_assembly_meet_characters_viewset = ApiAssemblyMeetCharactersViewSet
