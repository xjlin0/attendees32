import time

from django.db.models.aggregates import Count
from django.db.models import Q
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework.response import Response
from rest_framework.utils import json

from attendees.occasions.models import Attendance
from attendees.persons.models import Utility, AttendingMeet
from attendees.persons.serializers import AttendingMeetEtcSerializer
from attendees.persons.services import AttendingMeetService
from attendees.users.authorization.access import visible_attendees


class ApiOrganizationMeetCharacterAttendingMeetsViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows Team to be viewed or edited.
    Todo 20220514: add DrfSpyGuard and needed seeds json
    Todo 20220514: make API returns only current users attendinmeets if not admin
    """

    serializer_class = AttendingMeetEtcSerializer
    #: What the attendingmeets grid can group by
    GROUP_COLUMNS = ("attending", "category", "character", "finish", "meet", "meet__assembly", "start", "team")

    def list(self, request, *args, **kwargs):
        group_string = request.query_params.get(
            "group", '[{}]'
        )  # [{"selector":"meet","desc":false,"isExpanded":false}] if grouping
        group_column = Utility.known_selector(json.loads(group_string)[0].get('selector'), self.GROUP_COLUMNS)
        search_value = json.loads(self.request.query_params.get("filter", "[[null]]"))[0][-1]
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        start = self.request.query_params.get("start")
        finish = self.request.query_params.get("finish")

        if page is not None:
            if group_column:
                filters = Q(meet__slug__in=request.query_params.getlist("meets[]", [])).add(
                    Q(character__slug__in=request.query_params.getlist("characters[]", [])), Q.AND).add(
                    Q(meet__assembly__division__organization=request.user.organization), Q.AND)
                filters &= AttendingMeetService.visible_to_q(request.user)  # Q.add() returns its argument when that's an OR

                if start:
                    filters.add((Q(finish__isnull=True) | Q(finish__gte=start)), Q.AND)
                if finish:
                    filters.add((Q(start__isnull=True) | Q(start__lte=finish)), Q.AND)

                if search_value:
                    filters.add((Q(attending__registration__registrant__infos__icontains=search_value)
                                |
                                Q(attending__attendee__infos__icontains=search_value)
                                |
                                Q(infos__icontains=search_value)), Q.AND)

                counters = AttendingMeet.objects.filter(filters).values(group_column).order_by(group_column).annotate(count=Count(group_column))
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
            )  # [{"selector":"meet","desc":false,"isExpanded":false}] if grouping
            orderby_list = json.loads(
                self.request.query_params.get(
                    "sort",
                    '[{"selector":"meet","desc":false},{"selector":"start","desc":false}]',
                )
            )  # order_by('meet','start')
            # Todo: add group column to orderby_list
            if pk:
                filters = Q(meet__assembly__division__organization=current_user_organization).add(Q(pk=pk), Q.AND)
                filters.add(AttendingMeetService.visible_to_q(current_user), Q.AND)
                return AttendingMeet.objects.filter(filters)

            else:
                if group_string:
                    groups = json.loads(group_string)
                    orderby_list.insert(
                        0, {"selector": groups[0]["selector"], "desc": groups[0]["desc"]}
                    )

                return AttendingMeetService.by_organization_meet_characters(
                    current_user=self.request.user,
                    meet_slugs=self.request.query_params.getlist("meets[]", []),
                    character_slugs=self.request.query_params.getlist("characters[]", []),
                    start=self.request.query_params.get("start"),
                    finish=self.request.query_params.get("finish"),
                    orderbys=orderby_list,
                    filter=self.request.query_params.get("filter"),
                )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization?"
            )

    def require_visible_attending(self, serializer):
        attending = serializer.validated_data.get("attending")
        if attending and not visible_attendees(self.request.user).filter(pk=attending.attendee_id).exists():
            time.sleep(2)
            raise PermissionDenied(detail="Not allowed to enroll that attendee")

    def perform_create(self, serializer):
        self.require_visible_attending(serializer)
        instance = serializer.save()
        instance.attending.attendee.save(update_fields=['modified'])

    def perform_update(self, serializer):
        self.require_visible_attending(serializer)
        instance = serializer.save()
        instance.attending.attendee.save(update_fields=['modified'])

    def perform_destroy(self, instance):
        allowed_groups = [group for group in instance.meet.infos.get('allowed_groups', []) if group != "organization_participant"]  # intentionally forbid user to delete him/herself
        if self.request.user.belongs_to_groups_of(allowed_groups):
            Attendance.objects.filter(
                gathering__meet=instance.meet,
                gathering__start__gte=Utility.now_with_timezone(),
                attending=instance.attending
            ).delete()  # delete only future attendance
            target_attendee = instance.attending.attendee
            instance.delete()
            target_attendee.save(update_fields=['modified'])

        else:
            time.sleep(2)
            raise PermissionDenied(
                detail=f"Not allowed to delete {instance.__class__.__name__}"
            )


api_organization_meet_character_attendingmeets_viewset = ApiOrganizationMeetCharacterAttendingMeetsViewSet
