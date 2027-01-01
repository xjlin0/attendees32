import json

from django.contrib.auth.decorators import login_required
from django.db.models import QuerySet
from django.utils.decorators import method_decorator
from rest_framework.viewsets import ReadOnlyModelViewSet

from attendees.persons.serializers import AttendeeMinimalSerializer
from attendees.persons.services import AttendeeService


@method_decorator([login_required], name="dispatch")
class ApiDatagridDataAttendeesViewSet(ReadOnlyModelViewSet):  # from GenericAPIView
    """
    API endpoint that allows Attending to be viewed.
    """

    serializer_class = AttendeeMinimalSerializer

    def datagrid_params(self, **extra):
        """
        filter = '["attendee","contains","Lydia"]', 'filter: ["attendee.division","=",2]' or '[["id","=",3],"and",["attendee","contains","John"]]'
        group =  '[{"selector":"attendee.division","desc":false,"isExpanded":false}]'
        Datagrid can't send array in standard url params since filters can be dynamic nested arrays.
        """
        return dict(
            current_user=self.request.user,
            meets=json.loads(self.request.query_params.get("meets", "[]")),
            orderby_string=self.request.query_params.get(
                "sort", '[{"selector":"created","desc":true}]'
            ),  # default order
            filters_list=json.loads(self.request.query_params.get("filter", "[]")),
            include_dead=self.request.query_params.get("include_dead"),
            **extra,
        )

    # Todo: probably also need to check if the assembly belongs to the division
    def get_queryset(self):
        """
        still need to work with filter and grouping and move to service layer
        :return: queryset ordered by query params from DataGrid
        """
        attendees = AttendeeService.by_datagrid_params(**self.datagrid_params())
        return AttendeeMinimalSerializer.prefetch(attendees) if isinstance(attendees, QuerySet) else attendees

    def list(self, request, *args, **kwargs):
        """
        A page of the grid. Unless its sort or filter refers to the per-attendee aggregates, the page is cut from
        the attendees without them (the same rows, in the same order, counted the same), and the aggregates are
        computed for that page's rows only, instead of for every attendee in the organization first.
        """
        params = self.datagrid_params()
        if self.paginator is None or AttendeeService.datagrid_page_needs_aggregates(
            params["current_user"], params["meets"], params["orderby_string"], params["filters_list"]
        ):
            return super().list(request, *args, **kwargs)
        plain = AttendeeService.by_datagrid_params(**self.datagrid_params(with_aggregates=False))
        if not isinstance(plain, QuerySet):
            return super().list(request, *args, **kwargs)
        page = self.paginate_queryset(plain)
        if page is None:
            return super().list(request, *args, **kwargs)
        ids = [attendee.pk for attendee in page]
        rows = {
            attendee.pk: attendee
            for attendee in AttendeeMinimalSerializer.prefetch(
                AttendeeService.by_datagrid_params(**params).filter(pk__in=ids).order_by()
            )
        }
        serializer = self.get_serializer([rows[pk] for pk in ids], many=True)
        return self.get_paginated_response(serializer.data)


api_datagrid_data_attendees_viewset = ApiDatagridDataAttendeesViewSet
