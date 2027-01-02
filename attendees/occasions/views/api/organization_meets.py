import re

from django.db.models import F, Prefetch, Q
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.response import Response
from schedule.models import EventRelation

from attendees.occasions.models import Meet
from attendees.occasions.serializers.meet import MeetSerializer
from attendees.persons.models import Utility
from attendees.users.authorization.access import readable_meets_q


class OrganizationMeetsViewSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows all/grouped Meet in current user's organization filtered by date to be viewed.
    ps. Generally speaking meets canNOT be filtered by start/finish unless specified sinces user may want to see future/past ones.
    Todo 20210711 only coworkers/organizers can see all Meets, general users should only see what they attended
    Todo 20210815 if limiting by meet's shown_audience, non-coworker assigned to non-public meets won't show
    """

    serializer_class = MeetSerializer
    SEARCHABLE_FIELDS = frozenset({"display_name", "slug", "assembly__display_name"})

    def list(self, request, *args, **kwargs):
        grouping = request.query_params.get("grouping")
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)

        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(
                Utility.transform_result(serializer.data, grouping)
            )

        serializer = self.get_serializer(queryset, many=True)
        return Response(Utility.transform_result(serializer.data, grouping))

    def get_queryset(self):
        current_user_organization = self.request.user.organization
        model = self.request.query_params.get("model")
        user_groups = self.request.user.groups.values_list('name', flat=True)

        if current_user_organization and user_groups:
            start = self.request.query_params.get("start")
            finish = self.request.query_params.get("finish")
            search_value = self.request.query_params.get("searchValue")
            search_expression = self.request.query_params.get("searchExpr")
            search_operation = self.request.query_params.get("searchOperation")
            assemblies = self.request.query_params.getlist("assemblies[]")
            extra_filter = Q(assembly__division__organization=current_user_organization)

            extra_filter.add(readable_meets_q(self.request.user), Q.AND)

            if model:
                extra_filter.add(Q(infos__allowed_models__regex=fr'({re.escape(model)})'), Q.AND)

            if assemblies:
                extra_filter.add(Q(assembly__in=assemblies), Q.AND)

            if search_value and search_operation == 'contains':  # only contains supported now
                normalized_expr = str(search_expression or "").replace(".", "__")
                if normalized_expr not in self.SEARCHABLE_FIELDS:
                    raise ValidationError({"searchExpr": f"Searching by '{search_expression}' is not supported."})
                terms = {f'{normalized_expr}__icontains': search_value}
                extra_filter.add(Q(**terms), Q.AND)

            if start:
                extra_filter.add(Q(finish__gte=start), Q.AND)

            if finish:
                extra_filter.add(Q(start__lte=finish), Q.AND)

            event_relations_prefetch = Prefetch(
                'event_relations',
                queryset=EventRelation.objects.filter(distinction='source').select_related('event__rule'),
            )

            return (
                Meet.objects.select_related('assembly__division').filter(extra_filter)
                .annotate(
                    assembly_name=F("assembly__display_name"),
                )
                .order_by('assembly__display_order', 'assembly_name', 'display_name')
                .prefetch_related(event_relations_prefetch)
            )

        else:
            raise AuthenticationFailed(
                detail="Have you registered any events/groups of the organization?"
            )


organization_meets_viewset = OrganizationMeetsViewSet
