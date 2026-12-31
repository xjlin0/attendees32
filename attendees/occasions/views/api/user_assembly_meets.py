import time

from django.contrib.auth.decorators import login_required
from django.db.models import Case, F, Prefetch, When
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import viewsets
from rest_framework.exceptions import AuthenticationFailed
from schedule.models import EventRelation

from attendees.occasions.models import Meet
from attendees.occasions.serializers.meet import MeetSerializer
from attendees.persons.models import Attendee, AttendingMeet
from attendees.users.authorization.meet_scope import MeetScopedMixin


@method_decorator([login_required], name="dispatch")
class ApiUserAssemblyMeetsViewSet(MeetScopedMixin, viewsets.ModelViewSet):
    """
    API endpoint that allows Meet to be viewed or edited.
    """

    serializer_class = MeetSerializer

    def get_queryset(self):
        """
        Todo: this endpoint is used by datagrid_attendee_update_view page (with params).
              Do check if the editor and the editing target relations and permissions
        ps. Generally speaking meets canNOT be filtered by start/finish since users may want to see future/past ones.
        :return:
        """
        current_user = self.request.user
        current_user_organization = current_user.organization
        target_attendee = get_object_or_404(
            Attendee,
            pk=self.request.META.get(
                "HTTP_X_TARGET_ATTENDEE_ID", current_user.attendee_uuid_str() or None
            ),
        )
        # Todo 20200530: filter meets by user's group like Meet.objects.filter(infos__allowed_groups__0__in=['children_coworker', 'hi']) if infos = {'allowed_groups': ['children_coworker', 'data_organizer']}
        if hasattr(current_user, 'attendee') and current_user_organization:
            filters = {"assembly__division__organization": current_user_organization}
            model = self.request.query_params.get("model")
            assemblies = self.request.query_params.getlist("assemblies[]")
            search_value = self.request.query_params.get("searchValue")
            search_operation = self.request.query_params.get("searchOperation")

            if search_value and search_operation == 'contains':
                search_column = self.request.query_params.get("searchExpr")
                filters[f'{search_column}__icontains'] = search_value

            if assemblies:
                filters["assembly__in"] = assemblies

            if model:
                filters["infos__allowed_models__regex"] = fr'({model})'

            event_relations_prefetch = Prefetch(
                'event_relations',
                queryset=EventRelation.objects.filter(distinction='source').select_related('event__rule'),
            )

            return (
                Meet.objects.select_related('assembly__division').filter(**filters)
                .annotate(
                    assembly_name=F("assembly__display_name"),
                )
                .order_by(
                    # The target attendee's own meets come first: the attendee
                    # page's participation grid reads only the first page of
                    # this endpoint to name its rows, so a meet missing from
                    # it shows as a blank row.
                    Case(
                        When(
                            id__in=AttendingMeet.objects.filter(
                                attending__attendee=target_attendee
                            )
                            .values_list("meet")
                            .distinct(),
                            then=0,
                        ),
                        default=1,
                    ),
                    'assembly_name',
                )
                .prefetch_related(event_relations_prefetch)
            )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have you registered any events of the organization? Does your user associate with an attendee?"
            )


api_user_assembly_meets_viewset = ApiUserAssemblyMeetsViewSet
