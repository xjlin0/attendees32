import ast

from django.contrib.auth.decorators import login_required
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.utils import json

from attendees.occasions.serializers import AttendanceStatsSerializer
from attendees.occasions.services import AttendanceService


@method_decorator([login_required], name="dispatch")
class ApiOrganizationMeetCharacterAttendanceStatsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Stats of Attendance to be returned, currently not support sorting
    and search only support attendee's names
    """

    serializer_class = AttendanceStatsSerializer

    def get_queryset(self):
        user_organization = self.request.user.organization
        if user_organization:
            try:
                orderby_list = json.loads(
                    self.request.query_params.get(
                        "sort",
                        '[{"selector":"count","desc":true},{"selector":"attending_name","desc":false}]',
                    )
                )
            except (ValueError, TypeError):
                raise ValidationError({"sort": "Invalid sort expression."})
            if not isinstance(orderby_list, list):
                raise ValidationError({"sort": "Sort must be a JSON list."})

            raw_filter = self.request.query_params.get("filter")
            if raw_filter is None:
                name_search = [[None]]
            else:
                try:
                    name_search = json.loads(raw_filter)
                except (ValueError, TypeError):
                    try:
                        name_search = ast.literal_eval(raw_filter)
                    except (ValueError, SyntaxError, TypeError, MemoryError):
                        raise ValidationError({"filter": "Invalid filter expression."})
                if not isinstance(name_search, list):
                    raise ValidationError({"filter": "Filter must be a list."})

            return AttendanceService.attendance_count(
                    user_organization=user_organization,
                    meet_slugs=self.request.query_params.getlist("meets[]", []),
                    character_slugs=self.request.query_params.getlist("characters[]", []),
                    team_ids=self.request.query_params.getlist("teams[]", []),
                    category_ids=self.request.query_params.getlist("categories[]", []),
                    start=self.request.query_params.get("start"),
                    finish=self.request.query_params.get("finish"),
                    orderbys=orderby_list,
                    name_search=name_search,
                    visible_to=self.request.user,
                )  # The start/finish will filter on Gathering instead of Attendance!!

        else:
            raise AuthenticationFailed(
                detail="Has your account assigned an organization?"
            )


api_organization_meet_character_attendance_stats_viewset = ApiOrganizationMeetCharacterAttendanceStatsViewSet
