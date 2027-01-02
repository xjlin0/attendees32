import ast
import json

from django.db.models import Q
from rest_framework import viewsets
from rest_framework.exceptions import ValidationError

from attendees.persons.models import Relation, Attendee
from attendees.persons.serializers import RelationSerializer
from attendees.persons.services import AttendeeService


class ApiAllRelationsViewsSet(viewsets.ReadOnlyModelViewSet):
    """
    API endpoint that allows Relation(Role) to be viewed. It's public and not org limited.
    Note: 0 (hidden, by server) and 38(passenger, by UI) are not exposed to avoid duplicating relationships
    """

    serializer_class = RelationSerializer

    def get_queryset(self):
        relation_id = self.request.query_params.get("relation_id")
        category_id = self.request.query_params.get("category_id")
        relative = self.request.query_params.get("relative", '""')
        filters_list_string = self.request.query_params.get("filter", "[]")
        try:
            filters_list = json.loads(filters_list_string)
        except (ValueError, TypeError):
            try:
                filters_list = ast.literal_eval(filters_list_string)
            except (ValueError, SyntaxError, TypeError, MemoryError):
                raise ValidationError({"filter": "Invalid filter expression."})
        if not isinstance(filters_list, list):
            raise ValidationError({"filter": "Filter must be a list."})

        if relation_id:
            return Relation.objects.filter(pk=relation_id)
        else:
            init_query = Q(is_removed=False)
            if category_id != str(Attendee.FAMILY_CATEGORY) and not self.request.user.is_counselor():
                init_query.add(Q(pk=7), Q.AND)  # Counselors can see other relationships. Others can only see driver

            if relative:
                try:
                    relative_json = json.loads(relative)
                except (ValueError, TypeError):
                    raise ValidationError({"relative": "Invalid relative parameter."})
                if relative_json in [True, False]:
                    init_query.add(Q(relative=relative_json), Q.AND)

            final_query = init_query & AttendeeService.filter_parser(filters_list, None, self.request.user)
            return Relation.objects.filter(final_query).exclude(pk=0).order_by("display_order")  # pk 0 is for code use


api_all_relations_viewset = ApiAllRelationsViewsSet
