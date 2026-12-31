"""
Who may see or touch which records, for API views and services.

An attendee, meet, calendar... belongs to exactly one organization. DRF's create() never calls get_queryset(), so a
view's queryset protects neither creation nor the foreign keys a client sends; those are checked with the helpers here
and with attendees.utils.organization_scoped.
"""
from address.models import Address
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from attendees.occasions.models import Assembly, Gathering, Meet
from attendees.persons.models import Attendee, Folk
from attendees.users.models import MenuAuthGroup
from attendees.whereabouts.models import Campus, Division, Organization, Place, Property, Room, Suite

#: The pages whose write access (menu settings) includes recording attendances.
ATTENDANCE_WRITING_PAGES = (
    "attendances_list_view",
    "roster_list_view",
    "rosters_list_view",
    "datagrid_user_organization_attendances",
)
GATHERING_WRITING_PAGES = ("gatherings_list_view",)
FAST_ONBOARD_WRITING_PAGES = ("rosters_list_view",)


def visible_attendees(user, manager=None):
    """
    The attendees whose details a user may see: everyone of the organization for the groups of
    groups_see_all_meets_attendees, otherwise the user's own attendee and those the user schedules.
    :param manager: Attendee.all_objects to include the soft-deleted ones, for those who may see everyone
    """
    if not user.organization:
        return Attendee.objects.none()
    if user.can_see_all_organizational_meets_attendees():
        return (manager or Attendee.objects).filter(division__organization=user.organization)
    if not hasattr(user, "attendee"):
        return Attendee.objects.none()
    return user.attendee.scheduling_attendees().filter(division__organization=user.organization)


def can_write_on_pages(user, url_names):
    """Whether the menu settings let any of the user's groups write on one of the pages."""
    return user.is_superuser or MenuAuthGroup.objects.filter(  # one row, so it's the user's own group that writes
        auth_group__in=user.groups.all(),
        write=True,
        menu__url_name__in=url_names,
        menu__is_removed=False,
    ).exists()


def require_write_on_pages(user, url_names, detail):
    if not can_write_on_pages(user, url_names):
        raise PermissionDenied(detail=detail)


def readable_meets_q(user, meet_path=""):
    """
    Limits a query to the meets which name one of the user's groups in infos.allowed_groups, as the meet pickers do
    (OrganizationMeetsViewSet).
    :param meet_path: lookup path from the queried model to its meet, such as "gathering__meet"
    """
    lookup = f"{meet_path}__infos__allowed_groups__contains" if meet_path else "infos__allowed_groups__contains"
    readable = Q(pk__in=[])
    for group_name in user.groups.values_list("name", flat=True):
        readable |= Q(**{lookup: [group_name]})
    return readable


def assembly_of_division(user, division_slug, assembly_slug):
    """
    The assembly named by both slugs of the url, only when it is in that division and the division is in the user's
    organization; None otherwise.
    """
    if not user.organization:
        return None
    return Assembly.objects.filter(
        slug=assembly_slug,
        division__slug=division_slug,
        division__organization=user.organization,
    ).first()


def visible_places(user):
    """The organization's places, but those of attendees and families only when the user may see the attendee."""
    if not user.organization:
        return Place.objects.none()
    places = Place.objects.filter(organization=user.organization)
    if not user.can_see_all_organizational_meets_attendees():
        attendee_type, folk_type = (ContentType.objects.get_for_model(model) for model in (Attendee, Folk))
        attendees = visible_attendees(user)
        folks = Folk.objects.filter(attendees__in=attendees, folkattendee__is_removed=False)
        places = places.filter(
            ~Q(content_type__in=[attendee_type, folk_type])
            | Q(content_type=attendee_type, object_id__in=[str(pk) for pk in attendees.values_list("pk", flat=True)])
            | Q(content_type=folk_type, object_id__in=[str(pk) for pk in folks.values_list("pk", flat=True)])
        )
    return places


def organization_addresses(user):
    """
    The addresses, which have no organization themselves, of the organization's places and event sites. Home addresses
    are only shown of the attendees the user may see.
    """
    organization = user.organization
    places = visible_places(user).filter(address__isnull=False)
    address_type = ContentType.objects.get_for_model(Address)
    sites = {
        site_id
        for rows in (
            Meet.objects.filter(assembly__division__organization=organization),
            Gathering.objects.filter(meet__assembly__division__organization=organization),
        )
        for site_id in rows.filter(site_type=address_type).values_list("site_id", flat=True).distinct()
        if str(site_id).isdigit()
    }
    return Address.objects.filter(Q(pk__in=places.values("address_id")) | Q(pk__in=sites))


def organization_calendars_q(organization, user=None, distinction=None):
    """
    Limits a Calendar query to those related (CalendarRelation) to the organization, to a place or division of it, or
    to the user. Slugs and acronyms are names, two organizations can share a prefix of them.
    """
    owned = {
        Organization: Organization.objects.filter(pk=organization.pk),
        Division: Division.objects.filter(organization=organization),
        Campus: Campus.objects.filter(organization=organization),
        Property: Property.objects.filter(campus__organization=organization),
        Suite: Suite.objects.filter(property__campus__organization=organization),
        Room: Room.objects.filter(suite__property__campus__organization=organization),
    }
    if user is not None:
        owned[get_user_model()] = get_user_model().objects.filter(pk=user.pk)

    from schedule.models import CalendarRelation  # its app registers models late

    relations = Q(pk__in=[])
    for model, rows in owned.items():
        relations |= Q(
            content_type=ContentType.objects.get_for_model(model),
            object_id__in=list(rows.values_list("pk", flat=True)),
        )
    related = CalendarRelation.objects.filter(relations)
    if distinction:
        related = related.filter(distinction=distinction)
    return Q(pk__in=related.values("calendar_id"))
