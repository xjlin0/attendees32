import logging
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from attendees.persons.services import FastOnboardService
from attendees.users.authorization.meet_scope import TokenReadOnly

logger = logging.getLogger(__name__)


class ApiFastOnboardAttendeeViewSet(viewsets.ViewSet):
    """
    API endpoint to quickly onboard and enroll a new attendee into a meet.
    Supports atomic creation of kid attendee, optional parent attendee,
    family folk association, and gathering attendance check-in.
    """

    permission_classes = [IsAuthenticated, TokenReadOnly]  # it records attendances

    def handle_exception(self, exc):
        if isinstance(exc, DjangoValidationError):
            messages = exc.messages if hasattr(exc, "messages") else [str(exc)]
            detail_msg = " ".join(messages)
            return Response(
                {
                    "detail": detail_msg,
                    "birthday": detail_msg if any("date" in m.lower() for m in messages) else detail_msg,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            return super().handle_exception(exc)
        except Exception as unhandled_exc:
            logger.exception(f"Unhandled exception in {self.__class__.__name__}: {unhandled_exc}")
            return Response(
                {
                    "detail": f"Internal server error: {str(unhandled_exc)}",
                    "error": str(unhandled_exc),
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    def create(self, request, *args, **kwargs):
        meet_slug = request.data.get("meet_slug")
        if not meet_slug:
            raise ValidationError({"meet_slug": "meet_slug is required."})

        attendees_data = request.data.get("attendees_data")
        if not attendees_data:
            kid_data = request.data.get("kid_data")
            if kid_data and isinstance(kid_data, dict):
                attendees_data = [kid_data]
            elif isinstance(kid_data, list):
                attendees_data = kid_data

        if not attendees_data or not isinstance(attendees_data, list):
            raise ValidationError({"attendees_data": "attendees_data list is required."})

        companions = request.data.get("companions")
        if not companions and request.data.get("parent_data"):
            p_data = request.data.get("parent_data")
            companions = [p_data] if isinstance(p_data, dict) else p_data

        unaccompanied = bool(request.data.get("unaccompanied", False))
        gathering_id = request.data.get("gathering_id")
        target_folk_id = request.data.get("target_folk_id") or request.data.get("folk_id")
        create_new_folk = bool(request.data.get("create_new_folk", False))

        result = FastOnboardService.fast_onboard(
            current_user=request.user,
            meet_slug=meet_slug,
            attendees_data=attendees_data,
            companions=companions,
            unaccompanied=unaccompanied,
            gathering_id=gathering_id,
            target_folk_id=target_folk_id,
            create_new_folk=create_new_folk,
        )

        return Response(result, status=status.HTTP_201_CREATED)


api_fast_onboard_attendee_viewset = ApiFastOnboardAttendeeViewSet
