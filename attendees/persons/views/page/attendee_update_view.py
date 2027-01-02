from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.contrib.contenttypes.models import ContentType
from django.http import Http404
from django.shortcuts import redirect, render
from django.utils.decorators import method_decorator
from django.views.generic import UpdateView

from attendees.occasions.models import Meet
from attendees.persons.models import Attendee, Folk
from attendees.persons.services import AttendeeMergeService
from attendees.users.authorization import RouteAndSpyGuard
from attendees.users.authorization.access import visible_attendees
from attendees.users.models import Menu
from attendees.utils.view_helpers import get_object_or_delayed_403
from attendees.whereabouts.models import Division


@method_decorator([login_required], name='dispatch')
class AttendeeUpdateView(RouteAndSpyGuard, UpdateView):
    model = Attendee
    fields = "__all__"
    template_name = "persons/attendee_update_view.html"
    http_method_names = ["get", "head", "options"]  # the page saves through the API, a form posted here would skip its checks

    def get_object(self, queryset=None):
        # queryset = self.get_queryset() if queryset is None else queryset
        if queryset:
            return get_object_or_delayed_403(queryset)
        else:
            return None

    def dispatch(self, request, *args, **kwargs):
        # A link to a record that was merged away opens the record that holds it
        # now; the guards would only see a deleted record. Only redirect callers
        # who are allowed to see the target record in the same organization.
        if request.user.is_authenticated and request.user.organization_id is not None:
            merged_away = AttendeeMergeService.merged_away(kwargs.get("attendee_id"))
            if (
                merged_away is not None
                and merged_away.division.organization_id == request.user.organization_id
            ):
                primary = AttendeeMergeService.primary_of(merged_away)
                can_see = request.user.can_see_all_organizational_meets_attendees() or (
                    primary is not None
                    and visible_attendees(request.user).filter(pk=primary.pk).exists()
                )
                if can_see and primary is not None and not primary.is_removed:
                    return redirect(f"/persons/attendee/{primary.pk}?merged_from={merged_away.pk}")
        return super().dispatch(request, *args, **kwargs)

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        targeting_attendee_id = self.kwargs.get(
            "attendee_id", self.request.user.attendee_uuid_str()
        )  # if more logic needed when create new, a new view will be better
        can_merge = self.request.user.can_see_all_organizational_meets_attendees()
        # The records merged into this one, newest first, for the chip by the
        # title and the list it opens. Only a user who may merge sees them.
        # The one whose link was followed also gets a notice saying so.
        merged_from = AttendeeMergeService.merged_from(targeting_attendee_id) if can_merge else []
        for record in merged_from:
            record["followed"] = record["id"] == self.request.GET.get("merged_from")
            record["brought"] = _brought(record["moved"])
        show_create_attendee = self.kwargs.get(
            "show_create_attendee", Menu.user_can_create_attendee(self.request.user)
        )
        important_pasts = self.request.user.organization.infos.get('settings', {}).get('past_category_to_attendingmeet_meet', {})
        important_meets = {v: int(k) for k, v in important_pasts.items()}
        context.update(
            {
                "pasts_to_add": {meet.display_name: important_meets.get(meet.id) for meet in Meet.objects.filter(pk__in=important_meets.keys()).order_by('created')},
                "attendee_contenttype_id": ContentType.objects.get_for_model(Attendee).id,
                'user_organization_directory_meet': self.request.user.organization.infos.get('settings', {}).get('default_directory_meet'),
                "teams_endpoint": "/occasions/api/organization_meet_teams/",
                "folk_contenttype_id": ContentType.objects.get_for_model(Folk).id,
                "empty_image_link": f"{settings.STATIC_URL}images/empty.png",
                "show_create_attendee": show_create_attendee,
                "see_all_attendees": show_create_attendee and self.request.user.can_see_all_organizational_meets_attendees,
                "characters_endpoint": "/occasions/api/user_assembly_characters/",
                "organizational_characters_endpoint": "/occasions/api/organization_characters/",
                "meets_endpoint": "/occasions/api/user_assembly_meets/",
                "attendingmeets_endpoint": "/persons/api/datagrid_data_attendingmeet/",
                "geocoding_endpoint": "/whereabouts/api/update_spatial_for/",
                "assemblies_endpoint": "/occasions/api/user_assemblies/",
                "divisions_endpoint": "/whereabouts/api/user_divisions/",
                "addresses_endpoint": "/whereabouts/api/all_addresses/",
                "states_endpoint": "/whereabouts/api/all_states/",
                "relations_endpoint": "/persons/api/all_relations/",
                "pasts_endpoint": "/persons/api/categorized_pasts/",
                "categories_endpoint": "/persons/api/all_categories/",
                "registrations_endpoint": "/persons/api/all_registrations/",
                "relationships_endpoint": "/persons/api/attendee_relationships/",
                "related_attendees_endpoint": "/persons/api/related_attendees/",  # may not only be families
                "attendee_families_endpoint": "/persons/api/attendee_families/",
                "attendings_endpoint": "/persons/api/attendee_attendings/",
                "family_attendees_endpoint": "/persons/api/datagrid_data_familyattendees/",
                "family_category_id": Attendee.FAMILY_CATEGORY,
                "targeting_attendee_id": targeting_attendee_id,
                "grade_converter": self.request.user.organization.infos.get('grade_converter', []) if self.request.user.organization else [],
                "divisions": list(
                    Division.objects.filter(
                        organization=self.request.user.attendee.division.organization if hasattr(self.request.user, 'attendee') else self.request.user.organization,
                    ).values("id", "display_name", "infos")
                ),  # to avoid simultaneous AJAX calls
                "attendee_search": "/persons/api/datagrid_data_attendees/",
                "attendee_urn": "/persons/attendee/",
                "can_merge": can_merge,
                "merged_from": merged_from,
            }
        )
        return context

    def render_to_response(
        self, context, **kwargs
    ):  # attendee_id "new" only happened in attendee_create_view checked by RouteAndSpyGuard
        self_attendee = self.request.user.attendee if hasattr(self.request.user, 'attendee') else None
        if context[
            "targeting_attendee_id"
        ] == "new" or (self_attendee and self_attendee.under_same_org_with(context["targeting_attendee_id"])):
            if self.request.accepts("text/html"):
                context.update(
                    {"attendee_endpoint": "/persons/api/datagrid_data_attendee/"}
                )
                return render(self.request, self.get_template_names()[0], context)
        else:
            raise Http404("Did you assigned an attendee? Have you registered any events of the organization?")



# What a merge brought, in words. The plural is the key the service counts by.
BROUGHT = (
    ("enrollments", "enrollment"),
    ("check-ins", "check-in"),
    ("memberships", "membership"),
    ("addresses", "address"),
    ("notes", "note"),
    ("registrations", "registration"),
    ("logins", "login"),
)


def _brought(counts):
    """'2 check-ins, 1 enrollment and 1 note'; empty when nothing moved."""
    parts = [
        f"{counts[plural]} {plural if counts[plural] != 1 else singular}"
        for plural, singular in BROUGHT
        if counts.get(plural)
    ]
    if len(parts) > 1:
        parts[-2:] = [f"{parts[-2]} and {parts[-1]}"]
    return ", ".join(parts)


attendee_update_view = AttendeeUpdateView.as_view()
