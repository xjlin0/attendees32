import time

from django.contrib.auth.decorators import login_required
from django.db.models import Q
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed
from schedule.models import Calendar

from attendees.occasions.serializers import CalendarSerializer
from attendees.users.authorization.access import organization_calendars_q


@method_decorator([login_required], name="dispatch")
class OrganizationCalendarsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that may expose all calendars in current users organization filtered by users roles.
    Todo 20220924 make this API public and use domain name/Site as organization indicator
    """

    serializer_class = CalendarSerializer

    def get_queryset(self):
        user_organization = self.request.user.organization
        pk = self.kwargs.get("pk")
        distinction = self.request.query_params.get("distinction", "source")
        search_value = self.request.query_params.get("searchValue")
        search_expression = self.request.query_params.get("searchExpr")
        search_operation = self.request.query_params.get("searchOperation")
        if user_organization:
            extra_filter = organization_calendars_q(user_organization, self.request.user, distinction)

            if pk:
                extra_filter.add(Q(id=pk), Q.AND)

            if search_value and search_expression == 'name' and search_operation == 'contains':
                extra_filter.add(Q(name__icontains=search_value), Q.AND)


            return Calendar.objects.filter(extra_filter).order_by('name')

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Has your account assigned an organization?"
            )


api_organization_calendars_viewset = OrganizationCalendarsViewSet
