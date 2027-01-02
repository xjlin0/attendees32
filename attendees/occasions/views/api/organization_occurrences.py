import time, pytz
from datetime import datetime
from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.db.models import Q
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from schedule.models import Calendar, Event
from schedule.periods import Period
from urllib import parse

from attendees.occasions.serializers import OccurrenceSerializer
from attendees.users.authorization.access import organization_calendars_q


@method_decorator([login_required], name="dispatch")
class OccurrencesCalendarsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that may expose all calendars in current users organization filtered by users roles.
    Todo 20220924 make this API public and use domain name/Site as organization indicator
    """

    serializer_class = OccurrenceSerializer

    def get_queryset(self):
        iso_time_format = "%Y-%m-%dT%H:%M:%S.%f%z"
        user_organization = self.request.user.organization
        if not user_organization:
            return []
        user_organization_calendar = user_organization.calendar_relations.filter(distinction='source').first().calendar if user_organization.calendar_relations.filter(distinction='source').exists() else None
        calendar_id = self.request.query_params.get("calendar")
        start = self.request.query_params.get("start")
        end = self.request.query_params.get("end")
        if start and end:
            try:
                start_dt = datetime.strptime(start, iso_time_format)
                end_dt = datetime.strptime(end, iso_time_format)
            except ValueError:
                raise ValidationError({"detail": "Invalid start or end datetime format."})
            tzname = (
                self.request.COOKIES.get("timezone")
                or user_organization.infos.get("default_time_zone")
                or settings.CLIENT_DEFAULT_TIME_ZONE
            )
            try:
                user_time_zone = pytz.timezone(parse.unquote(tzname))
            except pytz.UnknownTimeZoneError:
                user_time_zone = pytz.timezone(settings.CLIENT_DEFAULT_TIME_ZONE)
            filters = organization_calendars_q(user_organization, self.request.user)
            parsed_calendar_id = None
            if calendar_id:
                try:
                    parsed_calendar_id = int(calendar_id)
                except ValueError:
                    raise ValidationError({"calendar": "Calendar id must be an integer."})
                filters.add(Q(pk=parsed_calendar_id), Q.AND)
            else:  # UI need all location calendars but not organization calendar which duplicates every events
                if user_organization_calendar:
                    filters.add(~Q(pk=user_organization_calendar.id), Q.AND)
            calendars = Calendar.objects.filter(filters)

            if calendars:
                if parsed_calendar_id is not None and user_organization_calendar and parsed_calendar_id == user_organization_calendar.id:
                    return Period(
                        Event.objects.filter(calendar__in=calendars),  # no need to filter for end_recurring_period
                        start_dt,
                        end_dt,
                        tzinfo=user_time_zone,
                    ).get_occurrences()

                else:   # UI is showing other calendar, needs all day events
                    return Period(
                        Event.objects.filter(
                            Q(calendar__in=calendars)
                            |
                            (Q(calendar=user_organization_calendar) & Q(description__startswith='allDay:')) if user_organization_calendar else Q(calendar__in=calendars)),
                        start_dt,
                        end_dt,
                        tzinfo=user_time_zone,
                    ).get_occurrences()

            else:
                raise AuthenticationFailed(
                    detail="Has your organization assigned a calendar? Please specify start and end time!"
                )
        return []


api_organization_occurrences_viewset = OccurrencesCalendarsViewSet
