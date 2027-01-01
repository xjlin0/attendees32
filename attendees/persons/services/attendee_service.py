import re
from contextlib import nullcontext
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from partial_date import PartialDate
import pghistory
from django.contrib.contenttypes.models import ContentType
from django.contrib.postgres.aggregates.general import StringAgg, JSONBAgg
from django.db import models, transaction
from django.db.models import Case, Exists, F, Func, OuterRef, Q, When, CharField, JSONField
from django.db.models.functions import Cast, Coalesce, Substr
from django.db.models.expressions import OrderBy, Value
from django.http import Http404
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.utils import json
from attendees.occasions.models import Meet
from attendees.persons.models import (  # , Relationship
    Attendee,
    Attending,
    AttendingMeet,
    Category,
    Folk,
    FolkAttendee,
    Registration,
    Relation,
    Utility, Past)
from .attending_service import AttendingService
from .folk_service import FolkService
from attendees.users.authorization.access import readable_meets_q
from attendees.whereabouts.models import Organization
from attendees.whereabouts.services import PlaceService


class AttendeeService:
    @staticmethod
    def by_assembly_meets(assembly, meet_slugs):
        return Attendee.objects.filter(
            attendings__meets__slug__in=meet_slugs,
            attendings__meets__assembly=assembly,
        ).order_by("last_name", "last_name2", "first_name", "first_name2")

    @staticmethod
    def get_related_ones_by_permission(current_user, checking_attendee_id):
        """
        data admin can check all attendee and their related_ones. User can check other attendee if user
        is that attendee's scheduler
        :param current_user: current_user
        :param checking_attendee_id: the attendee_id requested
        :return: user's related attendees if no attendee id provided, or the requested related attendees if by
                 scheduler, or empty set.
        """
        user_attendee = Attendee.objects.filter(user=current_user).first()

        if user_attendee:
            user_checking_id = checking_attendee_id or user_attendee.id
            if current_user.privileged():
                return (
                    Attendee.objects.filter(
                        Q(id=user_checking_id)
                        | Q(
                            from_attendee__to_attendee__id=user_checking_id,
                            from_attendee__scheduler=True,
                        )
                        # Todo: add all families for data managers
                    )
                    .distinct()
                    .order_by(
                        OrderBy(
                            Func(F("id"), function="'{}'=".format(user_checking_id)),
                            descending=True,
                        ),
                        "infos__names__original",
                    )
                )
            else:
                return (
                    Attendee.objects.filter(
                        Q(id=user_attendee.id)
                        | Q(
                            from_attendee__to_attendee__id=user_attendee.id,
                            from_attendee__scheduler=True,
                        )
                    )
                    .distinct()
                    .order_by(
                        OrderBy(
                            Func(F("id"), function="'{}'=".format(user_attendee.id)),
                            descending=True,
                        ),
                        "infos__names__original",
                    )
                )

        else:
            raise Http404("Your profile does not have attendee")

    @staticmethod
    def details(current_user, attendee_id):

        return []

    @staticmethod
    def find_related_ones(
        current_user, target_attendee, querying_attendee_id, filters_list
    ):
        """
        return target_attendee's related ones, including dead ones, according to current_user permissions
        :param current_user:
        :param target_attendee:
        :param querying_attendee_id:
        :param filters_list:
        # :param priority: indicate what return result should sort by
        :return: related attendees of targeting attendee, or matched attendee depends on filter conditions and
                 current user permissions
        """

        if current_user and target_attendee:
            sees_everyone = current_user.can_see_all_organizational_meets_attendees()
            qs = Attendee.objects if sees_everyone else target_attendee.related_ones
            if querying_attendee_id:
                return qs.filter(
                    pk=querying_attendee_id,
                    division__organization=current_user.organization,
                    is_removed=False,
                )
            else:
                if sees_everyone:
                    init_query = Q(
                        division__organization=current_user.organization
                    ).add(  # preventing browser hacks since
                        Q(is_removed=False), Q.AND
                    )
                    # not init_query.add(): it returns its argument when that's an OR, without the organization
                    final_query = init_query & AttendeeService.filter_parser(filters_list, None, current_user)
                    return qs.filter(final_query).order_by(
                        Case(
                            When(
                                id__in=target_attendee.related_ones.values_list(
                                    "id", flat=True
                                ),
                                then=0,
                            ),
                            default=1,
                        )
                    )  # https://stackoverflow.com/a/52047221/4257237
                else:
                    return qs.filter(division__organization=current_user.organization, is_removed=False)
        else:
            return []

    @staticmethod
    def by_datagrid_params(
        current_user, meets, orderby_string, filters_list, include_dead, with_aggregates=True
    ):
        """
        :param with_aggregates: False leaves out the per-attendee aggregates (DATAGRID_AGGREGATES), which the
                                attendees grid can then add for one page only (datagrid_page_needs_aggregates)
        :param current_user:
        :param meets: attendee participated assembly ids. Exception: if assembly is in organization's
                      all_access_assemblies, all attendee of the same org will be return
        :param orderby_string:
        :param filters_list:
        :param include_dead:
        :return:
        """
        if not hasattr(current_user, 'attendee'):
            return []
        visitor_meet_id = current_user.organization.infos.get("settings", {}).get("default_visitor_meet")
        now = datetime.now(timezone.utc)
        orderby_list = AttendeeService.orderby_parser(
            orderby_string, meets, current_user
        )
        init_query_q = {
            "division__organization": current_user.organization,
            "is_removed": False,
        }
        if not filters_list:  # a search also finds who has no family yet, such as a newcomer just added
            init_query_q["folks__category"] = Attendee.FAMILY_CATEGORY
        if not include_dead:
            init_query_q["deathday__isnull"] = True

        init_query = Q(
            **init_query_q
        )  # Todo: need filter on attending_meet finish_date

        # not init_query.add(): it returns its argument when that's an OR, without the organization
        final_query = init_query & AttendeeService.filter_parser(filters_list, meets, current_user)
        qs = (
            Attendee.objects
            if current_user.can_see_all_organizational_meets_attendees()
            else current_user.attendee.scheduling_attendees()
        )
        base = qs.select_related().prefetch_related()
        if with_aggregates:
            base = AttendeeService.with_datagrid_aggregates(base, now, visitor_meet_id, current_user)
        # Rows the chosen sort ties on (same gender, no birthday) come in id order, so a page is the same rows
        # whichever plan the database picks, and paging through ties neither repeats nor skips anyone.
        return base.filter(final_query).distinct().order_by(*orderby_list, "id")

    #: The per-attendee aggregates of the attendees grid (with_datagrid_aggregates).
    DATAGRID_AGGREGATES = ("attendingmeets", "folkcities", "visitor_since")

    @staticmethod
    def with_datagrid_aggregates(queryset, now, visitor_meet_id, user):
        """
        The attendees grid's per-attendee aggregates: current participations, family places, visitor since.
        Participations are those of the meets the user has columns for (AttendeesListView).
        """
        shown_meets = readable_meets_q(user, "attendings__attendingmeet__meet")
        if not user.can_see_all_organizational_meets_attendees():
            shown_meets &= Q(attendings__attendingmeet__meet__shown_audience=True)
        return queryset.annotate(
                attendingmeets=Coalesce(JSONBAgg(  # Coalesce required or null/true/false will break sorting
                    Func(
                        Value('attendingmeet_id'), 'attendings__attendingmeet',
                        Value('meet_slug'), 'attendings__meets__slug',
                        Value('attendingmeet_note'), 'attendings__attendingmeet__infos__note',
                        Value('attendingmeet_category'), 'attendings__attendingmeet__category',
                        function='jsonb_build_object',
                    ),
                    filter=shown_meets & Q(
                        attendings__attendingmeet__finish__gte=now, attendings__attendingmeet__is_removed=False,
                    ),
                    distinct=True,
                    default=[],
                ), Value('[]'), output_field=JSONField()),
                folkcities=Coalesce(JSONBAgg(  # Coalesce required or null/true/false will break sorting
                    Func(
                        Value('locality__name'), 'folks__places__address__locality__name',
                        Value('address__raw'), 'folks__places__address__raw',
                        Value('places__id'), 'folks__places__id',
                        function='jsonb_build_object',
                    ),
                    filter=(Q(folks__places__finish__isnull=True) | Q(folks__places__finish__gte=now)) & Q(folks__places__is_removed=False),
                    distinct=True,
                    default=[],
                ), Value('[]'), output_field=JSONField()),
                visitor_since=StringAgg(Substr(Cast('attendings__attendingmeet__start', CharField()), 1, 10),
                                        filter=Q(attendings__attendingmeet__meet=visitor_meet_id, attendings__attendingmeet__is_removed=False),
                                        delimiter=", ",
                                        distinct=True,
                                        default=None),
        )

    @staticmethod
    def datagrid_page_needs_aggregates(current_user, meets, orderby_string, filters_list):
        """
        Whether the grid's sort or filter refers to one of DATAGRID_AGGREGATES (a meet column sorts by
        attendingmeets). If not, the rows of a page are the same with or without them, so they can be computed
        for that page alone instead of for every attendee before the page is cut.
        """
        for sorter in AttendeeService.orderby_parser(orderby_string, meets, current_user):
            if not isinstance(sorter, str) or sorter.lstrip("-").split("__")[0] in AttendeeService.DATAGRID_AGGREGATES:
                return True

        def refers(q):
            for child in q.children:
                if isinstance(child, Q):
                    if refers(child):
                        return True
                elif isinstance(child, tuple) and child[0].split("__")[0] in AttendeeService.DATAGRID_AGGREGATES:
                    return True
            return False

        return refers(AttendeeService.filter_parser(filters_list, meets, current_user))

    @staticmethod
    def orderby_parser(orderby_string, meets, current_user):
        """
        generates sorter (column or OrderBy Func) based on user's choice
        :param orderby_string: JSON fetched from search params, will convert attendee.division to attendee__division
        :param meets: meet ids
        :param current_user:
        :return: a List of sorter for order_by()
        """
        meet_sorters = {  # this sorter only needed since there're dynamic columns (slug is column name)
            meet.slug: Func("attendingmeets", function="'[{\"meet_slug\":\"" + meet.slug + "\"}]'::jsonb <@ ")
            for meet in Meet.objects.filter(
                id__in=meets, assembly__division__organization=current_user.organization
            )
        }

        orderby_list = (
            []
        )  # sort attendingmeets is [{"selector":"<<dataField value in DataGrid>>","desc":false}]
        for orderby_dict in json.loads(orderby_string):
            field = Utility.queryable_path(orderby_dict.get("selector", "id"))
            if field in meet_sorters:
                sorter = OrderBy(
                    meet_sorters[field], descending=orderby_dict.get("desc", False)
                )
                orderby_list.append(sorter)
            else:
                direction = "-" if orderby_dict.get("desc", False) else ""
                orderby_list.append(direction + field)
        return orderby_list

    @staticmethod
    def _resolve_meet_slugs(meets, current_user):
        if not meets:
            return frozenset()
        if isinstance(meets, (set, frozenset)):
            return meets
        return frozenset(
            Meet.objects.filter(
                id__in=meets,
                assembly__division__organization=current_user.organization,
            ).values_list("slug", flat=True)
        )

    @staticmethod
    def _attending_meet_exists_q(lookup, value, negated=False):
        # Use EXISTS instead of joining attendings/attendingmeet/meet directly so
        # OR/AND filters do not create duplicate LEFT OUTER JOIN Cartesian products
        # alongside with_datagrid_aggregates().
        subquery = AttendingMeet.objects.filter(
            attending__attendee_id=OuterRef("pk"),
            finish__gte=datetime.now(timezone.utc),
            is_removed=False,
            **{lookup: value},
        )
        q = Q(Exists(subquery))
        return ~q if negated else q

    @staticmethod
    def filter_parser(filters_list, meets, current_user):
        """
        A recursive method return Q function based on multi-level filter conditions. When filtering
        for attendingmeet, it adds extra filters on attendingmeet__finish gte conditions.
        :param filters_list: a string of multi-level list of filter conditions
        :param meets: optional meet ids (or pre-resolved set of meet slugs)
        :param current_user:
        :return: Q function, could be an empty Q()
        """
        and_string = Q.AND.lower()
        or_string = Q.OR.lower()

        if filters_list:
            meet_slugs = AttendeeService._resolve_meet_slugs(meets, current_user)
            if and_string in filters_list and or_string in filters_list:
                raise Exception(
                    "Can't process both 'or'/'and' at the same level! please wrap them in separated lists."
                )
            elif ('!' in filters_list and and_string in filters_list) or ('!' in filters_list and or_string in filters_list):
                raise Exception(
                    "Can't process 'or'/'and' with Unary filter(!) at the same level, please wrap them in separated lists."
                )
            elif '!' == filters_list[0]:   # currently only support one element for unary filter
                return ~AttendeeService.filter_parser(filters_list[1], meet_slugs, current_user)
            elif filters_list[1] == and_string:
                and_list = [
                    element for element in filters_list if element != and_string
                ]
                and_query = AttendeeService.filter_parser(
                    and_list[0], meet_slugs, current_user
                )
                for and_element in and_list[1:]:
                    and_query.add(
                        AttendeeService.filter_parser(and_element, meet_slugs, current_user),
                        Q.AND,
                    )
                return and_query
            elif filters_list[1] == or_string:
                or_list = [element for element in filters_list if element != or_string]
                or_query = AttendeeService.filter_parser(
                    or_list[0], meet_slugs, current_user
                )
                for or_element in or_list[1:]:
                    or_query.add(
                        AttendeeService.filter_parser(or_element, meet_slugs, current_user),
                        Q.OR,
                    )
                return or_query

            field_name, operator, value = filters_list[0], filters_list[1], filters_list[2]
            if field_name == "attendings__meets__slug":
                if operator == "=":
                    return AttendeeService._attending_meet_exists_q("meet__slug", value)
                if operator == "<>":
                    return AttendeeService._attending_meet_exists_q("meet__slug", value, negated=True)
            elif field_name in meet_slugs:
                meet_lookups = {
                    "=": ("meet__display_name", False),
                    "startswith": ("meet__display_name__istartswith", False),
                    "endswith": ("meet__display_name__iendswith", False),
                    "contains": ("meet__display_name__icontains", False),
                    "notcontains": ("meet__display_name__icontains", True),
                    "<>": ("meet__display_name", True),
                }
                if operator in meet_lookups:
                    lookup, negated = meet_lookups[operator]
                    return AttendeeService._attending_meet_exists_q(lookup, value, negated=negated)

            converted_field = AttendeeService.field_convert(
                field_name, meet_slugs, current_user
            )
            if operator == "=":
                return Q(**{converted_field: value})
            elif operator == "startswith":
                return Q(**{converted_field + "__istartswith": value})
            elif operator == "endswith":
                return Q(**{converted_field + "__iendswith": value})
            elif operator == "contains":
                return Q(**{converted_field + "__icontains": value})
            elif operator == "notcontains":
                return ~Q(**{converted_field + "__icontains": value})
            elif operator == "<>":
                return ~Q(**{converted_field: value})
        return Q()

    @staticmethod
    def field_convert(query_field, meets, current_user):
        """
        some of the values are calculated cell values, and need to convert back to db field for search
        :return: string of fields in database
        """
        field_converter = {
            "self_phone_numbers": "infos__contacts",
            "self_email_addresses": "infos__contacts",
        }
        meet_slugs = AttendeeService._resolve_meet_slugs(meets, current_user)
        if query_field in meet_slugs:
            return "attendings__meets__display_name"

        return Utility.queryable_path(field_converter.get(query_field, query_field))

    @staticmethod
    def add_past(attendee, past_category_id, user_time_zone):
        category = Category.objects.get(pk=past_category_id)
        Past.objects.update_or_create(  # past does not have uniq key by natural
            organization=attendee.division.organization,
            content_type=ContentType.objects.get_for_model(attendee),
            object_id=attendee.id,
            category=category,
            when=PartialDate(datetime.now(user_time_zone).strftime('%Y-%m-%d')),
            display_name=f'become {category.display_name}',
            infos=Utility.relationship_infos(),
        )

    @staticmethod
    def end_all_activities(attendee, updating_attendee_uuid_str):
        """FamilyAttendee is not deleted since many people still memorise their passed away families"""
        for attending in attendee.attendings.all():
            AttendingService.end_all_activities(attending)

        now = datetime.now(timezone.utc)
        attendee.pasts.filter(Q(finish__isnull=True) | Q(finish__gte=now)).update(
            finish=now
        )
        attendee.places.filter(Q(finish__isnull=True) | Q(finish__gte=now)).update(
            finish=now
        )

        for family in attendee.families.filter(is_removed=False):
            if (
                family.folkattendee_set.filter(
                    (Q(finish__isnull=True) | Q(finish__gte=now)),
                    attendee__deathday__isnull=True,
                    is_removed=False,
                    attendee__is_removed=False,
                ).count()
                < 1
            ):  # single household family (after attendee's deathday updated)
                family.places.filter(
                    Q(finish__isnull=True) | Q(finish__gte=now)
                ).update(finish=now)

        attendee_id = str(attendee.id)
        for scheduler in Attendee.objects.filter(infos__schedulers__contains={attendee_id: True}):
            scheduler.infos['schedulers'][attendee_id] = False
            scheduler.infos['updating_attendees'][updating_attendee_uuid_str] = Utility.now_with_timezone().isoformat(timespec='minutes')
            scheduler.save()

        for contact in Attendee.objects.filter(infos__emergency_contacts__contains={attendee_id: True}):
            contact.infos['emergency_contacts'][attendee_id] = False
            contact.infos['updating_attendees'][updating_attendee_uuid_str] = Utility.now_with_timezone().isoformat(timespec='minutes')
            contact.save()

        attendee_user = attendee.user
        if attendee_user:
            attendee_user.is_active = False
            attendee_user.save()

    @staticmethod
    def destroy_with_associations(attendee):
        for attending in attendee.attendings.filter(is_removed=False):
            AttendingService.destroy_with_associations(attending)

        attendee.pasts.filter(is_removed=False).delete()

        # Relationship.objects.filter(
        #     (Q(from_attendee=attendee)
        #      |
        #      Q(to_attendee=attendee)),
        #     is_removed=False,
        # ).delete()

        for place in attendee.places.filter(is_removed=False):
            PlaceService.destroy_with_associations(place)

        for family in attendee.folks.filter(is_removed=False):
            FolkService.destroy_with_associations(family, attendee)

        for registration in Registration.objects.filter(
            registrant=attendee, is_removed=False
        ):
            registration.registrant = None
            if not registration.attending_set.filter(is_removed=False):
                registration.delete()
            else:
                registration.save()

        old_photo = attendee.photo
        if (
            old_photo
        ):  # Todo 20211102: may need to search photos of attendee name due to repeating import
            old_file = Path(old_photo.path)
            old_file.unlink(missing_ok=True)

        attendee_user = attendee.user
        if attendee_user:
            attendee.delete()
            attendee_user.delete()
        else:
            attendee.delete()
        # Todo 20211102: CCPA deletion requires history removal too

    @staticmethod
    def create_or_update_first_folk(attendee, folk_name, category_id, role_id, print_directory=False):
        potential_non_family_folk = attendee.folks.filter(category=category_id).first()
        folk, folk_created = Folk.objects.update_or_create(
            id=potential_non_family_folk.id if potential_non_family_folk else None,
            defaults={
                "division": attendee.division,
                "category": Category.objects.get(pk=category_id),
                "display_name": folk_name,
                "infos": {"print_directory": print_directory},
            },
        )
        FolkAttendee.objects.update_or_create(
            folk=folk,
            attendee=attendee,
            defaults={
                "folk": folk,
                "attendee": attendee,
                "role": Relation.objects.get(pk=role_id),
            },
        )
        return folk

    @staticmethod
    def get_g12_index(grade_converter):
        """
        Locates the 0-based index for G12 in grade_converter list.
        Returns None if not found.
        """
        if not grade_converter or not isinstance(grade_converter, list):
            return None
        for idx, item in enumerate(grade_converter):
            norm = str(item).strip().upper().replace(" ", "").replace("-", "")
            if norm in ("G12", "GRADE12", "12THGRADE"):
                return idx
        return None

    @staticmethod
    def advance_grades(organization_infos=None, organization_slug=None, dry_run=False):
        """
        Advances the school grade of all active attendees in organizations that have
        infos['grade_converter'] or infos['settings']['grade_converter'].
        - Skips organizations without grade_converter or with an empty list.
        - Uses grade_converter as the grade progression source and activation flag.
        - Strictly caps advancement at G12: students already at or past G12 are NOT incremented.
        - Preserves and logs pghistory snapshot.
        - Returns a structured dictionary of results for Celery logs and admin commands.
        """

        org_qs = Organization.objects.filter(is_removed=False)
        if organization_infos and isinstance(organization_infos, list):
            slugs = [
                item.get("organization_slug") or item.get("slug")
                for item in organization_infos
                if isinstance(item, dict) and (item.get("organization_slug") or item.get("slug"))
            ]
            if slugs:
                org_qs = org_qs.filter(slug__in=slugs)
        elif organization_slug:
            if isinstance(organization_slug, int) or (isinstance(organization_slug, str) and organization_slug.isdigit()):
                org_qs = org_qs.filter(id=int(organization_slug))
            else:
                org_qs = org_qs.filter(slug=organization_slug)

        total_updated = 0
        total_capped = 0
        orgs_processed = 0
        orgs_skipped = 0
        org_summaries = []

        with pghistory.context(modifier="advance grades"):
            for org in org_qs:
                raw_converter = (
                    (org.infos.get("settings") or {}).get("grade_converter")
                    or org.infos.get("grade_converter")
                ) if isinstance(org.infos, dict) else None
                if not raw_converter or not isinstance(raw_converter, list) or len(raw_converter) == 0:
                    orgs_skipped += 1
                    org_summaries.append({
                        "id": org.id,
                        "slug": org.slug,
                        "name": org.display_name,
                        "status": "skipped",
                        "reason": "No grade_converter configured in organization.infos",
                        "updated_count": 0,
                        "capped_count": 0,
                        "students": [],
                    })
                    continue

                g12_idx = AttendeeService.get_g12_index(raw_converter)
                org_updated = 0
                org_capped = 0
                student_details = []

                attendees_qs = Attendee.objects.filter(
                    division__organization=org,
                    is_removed=False,
                    merged_into__isnull=True,
                    deathday__isnull=True,
                    infos__fixed__grade__isnull=False,
                ).order_by("created")

                atomic_ctx = transaction.atomic() if not dry_run else nullcontext()
                with atomic_ctx:
                    for attendee in attendees_qs:
                        if not isinstance(attendee.infos, dict):
                            continue
                        fixed = attendee.infos.get("fixed", {})
                        if not isinstance(fixed, dict):
                            continue

                        raw_grade = fixed.get("grade")
                        if raw_grade is None:
                            continue

                        current_grade = None
                        if isinstance(raw_grade, (int, float)):
                            current_grade = int(raw_grade)
                        elif isinstance(raw_grade, str):
                            if raw_grade in raw_converter:
                                current_grade = raw_converter.index(raw_grade)
                            elif raw_grade.isdigit() or (raw_grade.startswith("-") and raw_grade[1:].isdigit()):
                                current_grade = int(raw_grade)

                        if current_grade is None:
                            continue

                        # Check if capped at or past G12
                        if g12_idx is not None and current_grade >= g12_idx:
                            org_capped += 1
                            continue
                        elif current_grade >= len(raw_converter) - 1:
                            org_capped += 1
                            continue

                        new_grade = current_grade + 1
                        old_grade_name = raw_converter[current_grade] if 0 <= current_grade < len(raw_converter) else str(current_grade)
                        new_grade_name = raw_converter[new_grade] if 0 <= new_grade < len(raw_converter) else str(new_grade)

                        student_details.append({
                            "attendee_id": str(attendee.id),
                            "name": attendee.display_label,
                            "old_grade": current_grade,
                            "old_grade_name": old_grade_name,
                            "new_grade": new_grade,
                            "new_grade_name": new_grade_name,
                        })

                        if not dry_run:
                            fixed["grade"] = new_grade
                            if "school_grade" in fixed and isinstance(fixed["school_grade"], int):
                                if fixed["school_grade"] < 12:
                                    fixed["school_grade"] += 1
                            attendee.infos["fixed"] = fixed
                            attendee.save(update_fields=["infos"])

                        org_updated += 1

                orgs_processed += 1
                total_updated += org_updated
                total_capped += org_capped
                org_summaries.append({
                    "id": org.id,
                    "slug": org.slug,
                    "name": org.display_name,
                    "status": "processed",
                    "reason": None,
                    "updated_count": org_updated,
                    "capped_count": org_capped,
                    "students": student_details,
                })

        return {
            "total_organizations": org_qs.count(),
            "organizations_processed": orgs_processed,
            "organizations_skipped": orgs_skipped,
            "total_updated": total_updated,
            "total_capped": total_capped,
            "organizations": org_summaries,
        }

    @staticmethod
    def normalize_phone_number(val):
        return Utility.normalize_phone_number(val)

