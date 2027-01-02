import logging
from django.contrib.auth.decorators import login_required
from django.contrib.contenttypes.models import ContentType
from django.utils.decorators import method_decorator
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from attendees.persons.models import Attendee, Folk
from attendees.users.authorization.access import visible_places
from attendees.whereabouts.models import Place
from attendees.whereabouts.services.coordinates_service import CoordinatesService

logger = logging.getLogger(__name__)


@method_decorator([login_required], name="dispatch")
class UpdateSpatialAPIView(APIView):
    """
    API endpoint to trigger geocoding for a specific Place's Address.
    Restricted to places the user is allowed to see and edit (their own/scheduled
    attendee or family places, or any place in the organization for privileged users).
    """

    def post(self, request, pk, format=None):
        logger.info(f"UpdateSpatialAPIView: {pk}")
        try:
            places_qs = visible_places(request.user)
            if not (
                request.user.is_superuser
                or request.user.can_see_all_organizational_meets_attendees()
            ):
                person_cts = [
                    ContentType.objects.get_for_model(Attendee),
                    ContentType.objects.get_for_model(Folk),
                ]
                places_qs = places_qs.filter(content_type__in=person_cts)
            place = places_qs.select_related("address").get(pk=pk)
        except Place.DoesNotExist:
            return Response(
                {"detail": "Place not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if not place.address:
            return Response(
                {"detail": "Place has no associated address."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # The service handles checking if it already has coordinates,
        # fetching from Google Maps, and updating the database.
        success, reason = CoordinatesService.geocode_address(place.address.id, return_details=True)

        if success:
            return Response(
                {"success": True, "detail": f"Address coordinates updated successfully: {reason}"},
                status=status.HTTP_200_OK,
            )
        else:
            return Response(
                {"success": False, "detail": f"Failed to update coordinates or skipped: {reason}"},
                status=status.HTTP_200_OK,  # 200 OK because the action completed (even if skipped/failed silently)
            )


api_update_spatial_view = UpdateSpatialAPIView.as_view()
