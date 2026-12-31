import logging
import time

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models.aggregates import Count
from django.db.models import Q
from rest_framework import serializers, status, viewsets
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework.utils import json

from attendees.occasions.models import Attendance
from attendees.occasions.serializers import AttendanceEtcSerializer
from attendees.occasions.services import AttendanceService
from attendees.persons.models import Utility
from attendees.users.authorization.access import ATTENDANCE_WRITING_PAGES, require_write_on_pages

logger = logging.getLogger(__name__)


class ApiOrganizationMeetCharacterAttendancesViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows Team to be viewed or edited.
    Todo 20220514: add DrfSpyGuard and needed seeds json
    Todo 20220514: make API returns only current users attendances if not admin
    """

    serializer_class = AttendanceEtcSerializer
    #: What the attendance grids can group by
    GROUP_COLUMNS = (
        "attending", "category", "character", "finish", "gathering", "gathering__meet", "gathering__meet__assembly",
        "start", "team",
    )

    def handle_exception(self, exc):
        if isinstance(exc, (DjangoValidationError, serializers.ValidationError)):
            messages = exc.messages if hasattr(exc, "messages") else (exc.detail if hasattr(exc, "detail") else [str(exc)])
            detail_msg = " ".join([str(m) for m in messages]) if isinstance(messages, (list, tuple)) else str(messages)
            return Response(
                {"detail": detail_msg},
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

    def require_write(self):
        require_write_on_pages(
            self.request.user, ATTENDANCE_WRITING_PAGES, "You do not have permission to change attendances."
        )

    def create(self, request, *args, **kwargs):
        self.require_write()
        attendance = AttendanceService.create_or_update_attendance(
            user=request.user,
            data=request.data,
            context=self.get_serializer_context(),
            only_visible=True,
        )
        serializer = self.get_serializer(attendance)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def perform_destroy(self, instance):
        self.require_write()
        super().perform_destroy(instance)

    def perform_update(self, serializer):
        self.require_write()
        AttendanceService.require_visible_attending(self.request.user, serializer.validated_data.get("attending"))
        attendance = serializer.save()
        AttendanceService.extend_attending_meet_if_needed(attendance)


    def list(self, request, *args, **kwargs):
        attendee = self.request.query_params.get("attendee")
        start = self.request.query_params.get("start")
        finish = self.request.query_params.get("finish")
        gatherings = self.request.query_params.getlist("gatherings[]", [])
        group_string = request.query_params.get(
            "group", '[{}]'
        )  # [{"selector":"gathering","desc":false,"isExpanded":false}] if grouping
        characters = request.query_params.getlist("characters[]", [])
        group_column = Utility.known_selector(json.loads(group_string)[0].get('selector'), self.GROUP_COLUMNS)
        search_value = json.loads(self.request.query_params.get("filter", "[[null]]"))[0][-1]  # could be [[null,"contains","jack"],"or",[null,"contains","jack"]] or [[[null,"contains","jack"],"or",[null,"contains","jack"]],"and",["gathering__meet__assembly","=",5]]
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)

        if page is not None:  # Todo 20220818 page is always there unless pagination removed on UI.
            if group_column:  # generating counter without the defined queryset
                filters = Q(gathering__meet__slug__in=request.query_params.getlist("meets[]", [])).add(
                    Q(gathering__meet__assembly__division__organization=request.user.organization), Q.AND)
                filters &= AttendanceService.visible_to_q(request.user)  # Q.add() returns its argument when that's an OR
                if start:
                    filters.add((Q(gathering__finish__gte=start)), Q.AND)
                if finish:
                    filters.add((Q(gathering__start__lte=finish)), Q.AND)

                if attendee:
                    filters.add((Q(attending__attendee_id=attendee)), Q.AND)

                if gatherings:
                    filters.add(Q(gathering__in=gatherings), Q.AND)

                if characters:  # attendance UI always send characters but roaster UI never send characters
                    filters.add(Q(character__slug__in=characters), Q.AND)

                if isinstance(search_value, str):
                    filters.add((Q(attending__registration__registrant__infos__icontains=search_value)
                                 |
                                 Q(attending__attendee__infos__icontains=search_value)
                                 |
                                 Q(gathering__display_name__icontains=search_value)
                                 |
                                 Q(infos__icontains=search_value)), Q.AND)

                counters = Attendance.objects.filter(filters).values(group_column).order_by(group_column).annotate(count=Count('*'))  # Count(group_column) won't count null values
                return Response(Utility.group_count(group_column, counters))

            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(
                Utility.transform_result(serializer.data, group_column)
            )

        serializer = self.get_serializer(queryset, many=True)
        return Response(Utility.transform_result(serializer.data, group_column))

    def get_queryset(self):
        current_user = self.request.user
        current_user_organization = current_user.organization

        if current_user_organization:
            pk = self.kwargs.get("pk")
            group_string = self.request.query_params.get(
                "group"
            )  # [{"selector":"gathering","desc":false,"isExpanded":false}] if grouping
            orderby_list = json.loads(
                self.request.query_params.get(
                    "sort",   # default sort on NON-NULLABLE column is needed for pagination
                    '[{"selector":"gathering","desc":false},{"selector":"id","desc":false}]',
                )
            )  # order_by('gathering','start')
            # Todo: add group colume to orderby_list
            if pk:
                filters = Q(
                    gathering__meet__assembly__division__organization=current_user_organization
                ).add(Q(pk=pk), Q.AND)
                filters.add(AttendanceService.visible_to_q(current_user), Q.AND)
                return Attendance.objects.filter(filters)

            else:
                if group_string:
                    groups = json.loads(group_string)
                    orderby_list.insert(
                        0, {"selector": groups[0]["selector"], "desc": groups[0]["desc"]}
                    )

                return AttendanceService.by_organization_meet_characters(
                    current_user=self.request.user,
                    meet_slugs=self.request.query_params.getlist("meets[]", []),
                    character_slugs=self.request.query_params.getlist("characters[]", []),
                    start=self.request.query_params.get("start"),
                    finish=self.request.query_params.get("finish"),
                    gatherings=self.request.query_params.getlist("gatherings[]", []),
                    orderbys=orderby_list,
                    attendee=self.request.query_params.get("attendee"),
                    photo_instead_of_gathering_assembly=self.request.query_params.get("photoInsteadOfGatheringAssembly"),
                    filter=self.request.query_params.get("filter"),
                )  # The start/finish will filter on Gathering instead of Attendance!!

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )


api_organization_meet_character_attendances_viewset = ApiOrganizationMeetCharacterAttendancesViewSet
