import logging
from datetime import datetime, timedelta

import pytz
from django.conf import settings
from django.db.models import F, Q, CharField, Value, When, Case, Count
from django.db.models.functions import Concat, Trim
from django.contrib.postgres.aggregates.general import StringAgg
from rest_framework.exceptions import PermissionDenied
from rest_framework.utils import json
from attendees.occasions.models import Attendance, Character, Gathering, Meet
from attendees.persons.models import Attendee, AttendingMeet, Category, Utility
from attendees.persons.services import AttendeeService
from attendees.users.authorization.access import readable_meets_q, visible_attendees

logger = logging.getLogger(__name__)


class AttendanceService:
    @staticmethod
    def by_assembly_meets_characters_gathering_intervals(
        assembly, meet_slugs, gathering_start, gathering_finish, character_slugs
    ):
        return (
            Attendance.objects.select_related()
            .filter(
                gathering__meet__assembly=assembly,
                gathering__meet__slug__in=meet_slugs,
                gathering__start__gte=gathering_start,
                gathering__finish__lte=gathering_finish,
                character__slug__in=character_slugs,
            )
            .order_by(
                "gathering__meet",
                "-gathering__start",
                "character__display_order",
            )
        )

    @staticmethod
    def by_organization_meets_gatherings_intervals(
        organization_slug, meet_slugs, gathering_ids, gathering_start, gathering_finish
    ):
        """
        :query: Find all gatherings of all Attendances of the current user, query everyone's
                Attendances in the found gatherings, so all coworker's Attendances in the
                current user participated gatherings will also show up.
        :param organization_slug:
        :param meet_slugs:
        :param gathering_ids: optional
        :param gathering_start:
        :param gathering_finish:
        :return:  user participation Attendances with coworkers Attendances
        """
        filters = {
            "gathering__meet__assembly__division__organization__slug": organization_slug,
            "gathering__meet__slug__in": meet_slugs,
            "gathering__start__gte": gathering_start,
            "gathering__finish__lte": gathering_finish,
        }

        if gathering_ids is not None:
            filters["gathering__id__in"] = gathering_ids

        return (
            Attendance.objects.select_related(
                "character",
                "team",
                "attending",
                "gathering",
                "attending__attendee",
            )
            .filter(**filters)
            .order_by(
                "gathering__meet",
                "-gathering__start",
                "character__display_order",
            )
        )

    @staticmethod
    def by_family_meets_gathering_intervals(
        admin_checking,
        attendee,
        current_user_organization,
        meet_slugs,
        gathering_start,
        gathering_finish,
    ):
        """
        :query: Find all gatherings of all Attendances of the current user and their kid/care receiver,
                , so all their "family" Attendances will show up.
        :param admin_checking:
        :param attendee:
        :param current_user_organization:
        :param meet_slugs:
        :param gathering_start:
        :param gathering_finish:

        :return:  Attendances of the logged in user and their kids/care receivers
        """
        extra_filters = {
            "gathering__meet__assembly__division__organization": current_user_organization,
            "gathering__meet__slug__in": meet_slugs,
            "gathering__start__lte": gathering_finish,
            "gathering__finish__gte": gathering_start,
        }

        if not admin_checking:
            extra_filters["gathering__meet__shown_audience"] = True

        return (
            Attendance.objects.select_related(
                "character",
                "team",
                "attending",
                "gathering",
                "attending__attendee",
            )
            .filter(
                Q(attending__attendee=attendee),
                # |
                # Q(attending__attendee__in=Relationship.objects.filter(
                #     to_attendee=attendee,
                #     scheduler=True
                # ).values_list('from_attendee')),
                **extra_filters
            )
            .order_by(
                "gathering__meet",
                "-gathering__start",
                "character__display_order",
            )
        )

    @staticmethod
    def visible_to_q(current_user):
        """
        Limits Attendances, listed, counted or fetched one by one, to those the user may see. Seeing everyone's
        is per meet: the meet needs to name one of the user's groups in infos.allowed_groups.
        """
        if current_user.can_see_all_organizational_meets_attendees():
            return readable_meets_q(current_user, "gathering__meet")
        if not hasattr(current_user, 'attendee'):
            return Q(pk__in=[])
        return (
            Q(attending__attendee__in=current_user.attendee.scheduling_attendees())
            | Q(attending__registration__registrant=current_user.attendee)
        )

    @staticmethod
    def require_visible_attending(user, attending):
        """Attendance can only be recorded of attendees the user may see."""
        if attending and not visible_attendees(user).filter(pk=attending.attendee_id).exists():
            raise PermissionDenied(detail="Not allowed to change attendances of that attendee")

    @staticmethod
    def by_organization_meet_characters(current_user, meet_slugs, character_slugs, start, finish, gatherings, orderbys, attendee, photo_instead_of_gathering_assembly=False, search_value=None, search_expression=None, search_operation=None, filter=None):
        orderby_list = AttendanceService.orderby_parser(orderbys)
        extra_filters = Q(
            gathering__meet__assembly__division__organization=current_user.organization
        ).add(Q(gathering__meet__slug__in=meet_slugs), Q.AND)

        if gatherings:
            extra_filters.add(Q(gathering__in=gatherings), Q.AND)

        if character_slugs:  # attendance list UI prevent sending no character, but roll call UI will send no character
            extra_filters.add(Q(character__slug__in=character_slugs), Q.AND)

        # Todo 20220512 let scheduler see other attendings too?
        extra_filters.add(AttendanceService.visible_to_q(current_user), Q.AND)

        if search_value and search_operation == 'contains' and search_expression == 'attending_label':  # only contains supported now
            extra_filters.add((Q(attending__registration__registrant__infos__icontains=search_value)
                               |
                               Q(attending__attendee__infos__icontains=search_value)), Q.AND)
        if start:   # warning: attendance start&finish is optional, so limiting on gathering is needed in datagrid
            # extra_filters.add((Q(finish__isnull=True) | Q(finish__gte=start)), Q.AND)
            extra_filters.add(Q(gathering__finish__gte=start), Q.AND)
        if finish:  # but if user search in popup editor, relax time limits to allow adding future new ones.
            # extra_filters.add((Q(start__isnull=True) | Q(start__lte=finish)), Q.AND)
            extra_filters.add(Q(gathering__start__lte=finish), Q.AND)

        if attendee:
            extra_filters.add((Q(attending__attendee_id=attendee)), Q.AND)

        if filter:  # only support single/double level so far
            filter_list = json.loads(filter)
            search_term = (filter_list[-1][-1]
                           if filter_list[1] == 'or'
                           else filter_list[0][0][-1]) if isinstance(filter_list[-1], list) else filter_list[-1]
            searching_by_panel = isinstance(search_term, str) and filter.count(search_term) == 3

            if isinstance(search_term, str) and searching_by_panel:
                extra_filters.add((Q(attending__registration__registrant__infos__icontains=search_term)
                                   |
                                   Q(gathering__display_name__icontains=search_term)
                                   |
                                   Q(infos__icontains=search_term)
                                   |
                                   Q(attending__attendee__infos__icontains=search_term)), Q.AND)
            elif not searching_by_panel:  # it's grouping
                filters = AttendeeService.filter_parser(filter_list, Meet.objects.filter(slug__in=meet_slugs), current_user)
                extra_filters.add(filters, Q.AND)

        attendee_name = Trim(
            Concat(
                Trim(Concat("attending__attendee__first_name", Value(' '), "attending__attendee__last_name",
                            output_field=CharField())),
                Value(' '),
                Trim(Concat("attending__attendee__last_name2", "attending__attendee__first_name2",
                            output_field=CharField())),
                output_field=CharField()
            )
        )

        register_name = Trim(
            Concat(
                Trim(Concat("attending__registration__registrant__first_name", Value(' '),
                            "attending__registration__registrant__last_name", output_field=CharField())),
                Value(' '),
                Trim(Concat("attending__registration__registrant__last_name2",
                            "attending__registration__registrant__first_name2", output_field=CharField())),
                output_field=CharField()
            )
        )

        annotations = {
            'attending_name': Case(
                When(attending__registration__isnull=True, then=attendee_name),
                When(attending__registration__isnull=False, then=Concat(
                    attendee_name,
                    Value(' by '),
                    register_name,
                    output_field=CharField()
                )),
                output_field=CharField()
            ),
            'attendee_id': F("attending__attendee__id"),
            'registrant_attendee_id': F("attending__registration__registrant_id"),
        }

        if photo_instead_of_gathering_assembly:
            annotations['photo'] = Case(
                When(attending__attendee__photo='', then=Value(f"{settings.STATIC_URL}images/empty.png")),
                default=Concat(
                    Value('/private-media/'),
                    "attending__attendee__photo",
                    output_field=CharField()
                ),
                output_field=CharField()
            )
            annotations['attending__attendee__infos__fixed__grade'] = F("attending__attendee__infos__fixed__grade")
            annotations['attending__attendee__infos__fixed__food_pref'] = F("attending__attendee__infos__fixed__food_pref")
        else:
            if not attendee:
                annotations['attending__attendee__first_name'] = F("attending__attendee__first_name")
                annotations['attending__attendee__last_name'] = F("attending__attendee__last_name")
                annotations['attending__attendee__first_name2'] = F("attending__attendee__first_name2")
                annotations['attending__attendee__last_name2'] = F("attending__attendee__last_name2")
            annotations['gathering_name'] = Trim(
                Concat("gathering__display_name",
                       Value(' in '),
                       "gathering__meet__display_name",
                        output_field=CharField()))
            annotations['assembly'] = F("gathering__meet__assembly")
            annotations['meet'] = F("gathering__meet")
        return Attendance.objects.annotate(**annotations).filter(extra_filters).order_by(*orderby_list)

    @staticmethod
    def attendance_count(user_organization, meet_slugs, character_slugs, team_ids, category_ids, start, finish, orderbys, name_search=[[None]], visible_to=None):
        orderby_list = AttendanceService.orderby_parser(orderbys)

        filters = Q(gathering__meet__slug__in=meet_slugs).add(
            Q(gathering__meet__assembly__division__organization=user_organization), Q.AND).add(
            Q(category__in=category_ids), Q.AND)

        if visible_to:  # a user, to only count the attendances they may see
            filters &= AttendanceService.visible_to_q(visible_to)

        if name_search[-1][-1]:
            filters.add(Q(Q(attending__attendee__infos__names__original__icontains=name_search[-1][-1])
                          |
                          Q(attending__attendee__infos__names__traditional__icontains=name_search[-1][-1])
                          |
                          Q(attending__attendee__infos__names__simplified__icontains=name_search[-1][-1])), Q.AND)

        if start:
            filters.add((Q(gathering__finish__gte=start)), Q.AND)
        if finish:
            filters.add((Q(gathering__start__lte=finish)), Q.AND)
        if character_slugs:
            filters.add(Q(character__slug__in=character_slugs), Q.AND)
        if team_ids:
            filters.add(Q(team__in=team_ids), Q.AND)

        attendee_name = Trim(
            Concat(
                Trim(Concat("attending__attendee__first_name", Value(' '), "attending__attendee__last_name",
                            output_field=CharField())),
                Value(' '),
                Trim(Concat("attending__attendee__last_name2", "attending__attendee__first_name2",
                            output_field=CharField())),
                output_field=CharField()
            )
        )

        register_name = Trim(
            Concat(
                Trim(Concat("attending__registration__registrant__first_name", Value(' '),
                            "attending__registration__registrant__last_name", output_field=CharField())),
                Value(' '),
                Trim(Concat("attending__registration__registrant__last_name2",
                            "attending__registration__registrant__first_name2", output_field=CharField())),
                output_field=CharField()
            )
        )

        return Attendance.objects.select_related(
            "character",
            "team",
            "attending",
            "gathering",
            "attending__attendee",
        ).filter(filters).values(
            'attending__attendee',
            'attending__attendee__infos__names__original',
            'attending__registration__registrant_id',
        ).annotate(
            count=Count('attending__attendee'),
            characters=StringAgg('character__display_name', delimiter=", ", distinct=True, default=None),
            teams=StringAgg('team__display_name', delimiter=", ", distinct=True, default=None),
            attending_name=Case(
                When(attending__registration__isnull=True, then=attendee_name),
                When(attending__attendee=F('attending__registration__registrant'), then=attendee_name),
                default=Concat(
                    attendee_name,
                    Value(' by '),
                    register_name,
                    output_field=CharField()
                ),
                output_field=CharField()
            ),
        ).order_by(*(orderby_list or ['attending_name']))

    @staticmethod
    def batch_create(begin, end, meet_slug, meet, user_time_zone, attendee_id=None):
        """
        Idempotently create attendances based on the following params and attendingmeet.

        :param begin: ISO format datetime string
        :param end: ISO format datetime string
        :param meet: Meet instance
        :param meet_slug: meet slug for error reporting
        :param user_time_zone: DEPRECATED - timezone is now derived from meet.infos['default_time_zone'] since users can be anywhere
        :param attendee_id: optional attendee id to filter
        :return: dict with success status and number of attendances created
        """
        number_created = 0
        iso_time_format = "%Y-%m-%dT%H:%M:%S.%f%z"
        user_begin_time = datetime.strptime(begin, iso_time_format)
        user_end_time = datetime.strptime(end, iso_time_format)

        # Validate that meet has default_time_zone configured
        if not meet or not meet.infos.get('default_time_zone'):
            results = {
                "success": False,
                "attendance_created": 0,
                "meet_slug": meet.slug if meet else meet_slug,
                "begin": begin,
                "end": end,
                "explain": (
                    f"CRITICAL: No meet or Meet '{meet.slug if meet else meet_slug}' must have "
                    f"'default_time_zone' configured in infos to avoid timezone ambiguity. "
                    f"Please set meet.infos['default_time_zone'] (e.g., 'America/Los_Angeles')."
                ),
            }
            return results

        # Use meet's canonical timezone instead of user_time_zone parameter
        canonical_time_zone = pytz.timezone(meet.infos['default_time_zone'])

        if meet and user_end_time > user_begin_time:
            begin_time = (
                user_begin_time if meet.start < user_begin_time else meet.start
            ).astimezone(canonical_time_zone)
            end_time = (
                user_end_time if meet.finish > user_end_time else meet.finish
            ).astimezone(canonical_time_zone)

            for gathering in meet.gathering_set.filter(finish__gte=begin_time, start__lte=end_time, infos__generate_attendance=True):
                # Force timezone conversion to canonical timezone for consistent comparison
                canonical_gathering_start = gathering.start.astimezone(canonical_time_zone)
                canonical_gathering_finish = gathering.finish.astimezone(canonical_time_zone)

                filters = {
                    'meet': meet,
                    'finish__gte': canonical_gathering_start,
                    'start__lte': canonical_gathering_finish,
                }
                if attendee_id:
                    filters['attending__attendee_id'] = attendee_id

                for attendingmeet in AttendingMeet.objects.filter(**filters):
                    attendance, attendance_created = Attendance.objects.get_or_create(
                        gathering=gathering,
                        attending=attendingmeet.attending,
                        character=attendingmeet.character,
                        team=attendingmeet.team,
                        defaults={
                            "gathering": gathering,
                            "attending": attendingmeet.attending,
                            "character": attendingmeet.character,
                            "team": attendingmeet.team,
                            "infos": meet.infos.get('attendance', {}),
                        },  # don't put time/place in attendance, since time/place may suddenly change by manager
                    )  # don't update attendance if exist since it may have customizations

                    if attendance_created:
                        number_created += 1

            results = {
                "success": True,
                "attendance_created": number_created,
                "meet_slug": meet.slug,
                "begin": begin_time,
                "end": end_time,
                "explain": "Please be aware that people can join the same gathering with different character and team.",
            }

        else:
            results = {
                "success": False,
                "attendance_created": number_created,
                "meet_slug": meet.slug if meet else meet_slug,
                "begin": begin,
                "end": end,
                "explain": "Meet or begin&end time invalid.",
            }

        return results

    @staticmethod
    def orderby_parser(orderbys):
        """
        generates sorter (column) based on user's choice
        :param orderbys: list of search params
        :return: a List of sorter for order_by()
        """
        orderby_dict = {}  # [{"selector":"<<dataField value in DataGrid>>","desc":false}]
        field_converter = {
            'gathering': 'gathering__display_name',
            'character': 'character__display_name',
            'attending': 'attending__attendee__infos__names__original',
            # 'attending_name': 'attending__attendee__infos__names__original',
        }

        for orderby in orderbys:
            raw_sort = orderby.get("selector", "id")
            field = Utility.queryable_path(field_converter.get(raw_sort, raw_sort))
            direction = "-" if orderby.get("desc", False) else ""
            orderby_dict[direction + field] = True

        return orderby_dict.keys()

    @staticmethod
    def create_or_update_attendance(user, data, context=None, only_visible=False):
        """
        Creates or updates an Attendance record.
        If gathering is missing or null, finds or creates the gathering first using GatheringService.
        Every id in the data is looked up in the user's organization, whoever calls.
        :param only_visible: whether the attendance and attendee also have to be among those the user may see. The
                             server's own batches record everyone enrolled, whoever starts them.
        """
        from rest_framework import serializers
        from attendees.occasions.serializers import AttendanceEtcSerializer
        from attendees.occasions.services import GatheringService

        data_dict = data.copy() if hasattr(data, 'copy') else dict(data)
        organization = user.organization
        context = {**(context or {}), "organization": organization}
        gathering_id = data_dict.get('gathering')

        # Strict validation: gathering must be an integer ID, integer string, or null/empty
        if gathering_id is not None and gathering_id != '':
            if not (isinstance(gathering_id, int) or (isinstance(gathering_id, str) and gathering_id.isdigit())):
                raise serializers.ValidationError({
                    "gathering": f"Expected an integer ID or null, but got '{gathering_id}'."
                })
            gathering_id = int(gathering_id)
            data_dict['gathering'] = gathering_id
        else:
            gathering_id = None
            data_dict['gathering'] = None

        if not gathering_id:
            meet = data_dict.get('meet')
            if not meet and data_dict.get('attending'):
                from attendees.persons.models import AttendingMeet
                attending_meet = AttendingMeet.objects.filter(
                    attending_id=data_dict.get('attending'),
                    meet__assembly__division__organization=organization,
                    is_removed=False,
                ).order_by('-finish').first()
                if attending_meet:
                    meet = attending_meet.meet_id
            start = data_dict.get('gathering_start') or data_dict.get('start')
            if not meet or not start:
                raise serializers.ValidationError({"gathering": "Gathering ID or (meet and start time) is required."})
            meet_lookup = {"pk": int(meet)} if str(meet).isdigit() else {"slug": meet}
            meet_obj = Meet.objects.filter(assembly__division__organization=organization, **meet_lookup).first()
            if not meet_obj:
                raise serializers.ValidationError({"gathering": f"Meet not found for: {meet}"})
            try:
                gathering_obj, _ = GatheringService.get_or_create_single_gathering(meet_obj, start)
            except Exception:
                logger.exception("Cannot find or create the gathering of meet %s", meet_obj.pk)
                raise serializers.ValidationError({"gathering": "No gathering can be made of this meet and start time."})
            gathering_id = gathering_obj.id
            data_dict['gathering'] = gathering_id

        # Check if attendance already exists for this attending and gathering
        attendance_id = requested_id = data_dict.get('id')
        if gathering_id:
            gathering_obj = Gathering.objects.filter(
                pk=gathering_id, meet__assembly__division__organization=organization
            ).select_related('meet').first()
            if not gathering_obj:
                raise serializers.ValidationError({"gathering": f"Gathering not found for: {gathering_id}"})
            if gathering_obj.meet:
                char_id = data_dict.get('character')
                if char_id:
                    char_obj = Character.objects.filter(pk=char_id).first()
                    if not char_obj or char_obj.assembly_id != gathering_obj.meet.assembly_id:
                        data_dict['character'] = (
                            gathering_obj.meet.major_character_id
                            or Character.objects.filter(assembly=gathering_obj.meet.assembly).values_list('id', flat=True).first()
                        )
                elif not char_id:
                    data_dict['character'] = (
                        gathering_obj.meet.major_character_id
                        or Character.objects.filter(assembly=gathering_obj.meet.assembly).values_list('id', flat=True).first()
                    )

        if not attendance_id:
            existing_attendance = Attendance.objects.filter(
                attending_id=data_dict.get('attending'),
                gathering_id=gathering_id,
                is_removed=False
            ).first()
            if existing_attendance:
                attendance_id = existing_attendance.id
                data_dict['id'] = attendance_id

        if attendance_id:
            instance = Attendance.objects.filter(
                AttendanceService.visible_to_q(user) if only_visible and requested_id else Q(),
                pk=attendance_id,
                gathering__meet__assembly__division__organization=organization,
            ).first()
            if not instance:
                raise serializers.ValidationError({"id": f"Attendance not found for: {attendance_id}"})
            serializer = AttendanceEtcSerializer(instance, data=data_dict, partial=True, context=context)
        else:
            serializer = AttendanceEtcSerializer(data=data_dict, context=context)

        serializer.is_valid(raise_exception=True)
        if only_visible:
            AttendanceService.require_visible_attending(user, serializer.validated_data.get("attending"))
        attendance = serializer.save()
        AttendanceService.extend_attending_meet_if_needed(attendance)
        return attendance

    @staticmethod
    def create_attendances_for_gathering(user, gathering):
        """
        Idempotently create attendances for all active AttendingMeets of a single gathering
        by delegating each new record to AttendanceService.create_or_update_attendance().
        """
        meet = gathering.meet
        meet_attendance_infos = (
            meet.infos.get("attendance", {})
            if isinstance(meet.infos, dict)
            else {}
        )
        attending_meets = AttendingMeet.objects.filter(
            meet=meet,
            finish__gte=gathering.start,
            start__lte=gathering.finish,
            attending__is_removed=False,
            attending__attendee__is_removed=False,
        ).select_related("attending")

        existing_attending_ids = set(
            Attendance.objects.filter(
                gathering=gathering,
                is_removed=False,
            ).values_list("attending_id", flat=True)
        )

        number_created = 0
        existing_count = 0
        for attendingmeet in attending_meets:
            if attendingmeet.attending_id in existing_attending_ids:
                existing_count += 1
                continue
            AttendanceService.create_or_update_attendance(
                user,
                {
                    "gathering": gathering.id,
                    "attending": attendingmeet.attending_id,
                    "character": attendingmeet.character_id,
                    "team": attendingmeet.team_id,
                    "category": Attendee.SCHEDULED_CATEGORY,
                    "infos": dict(meet_attendance_infos),
                },
            )
            existing_attending_ids.add(attendingmeet.attending_id)
            number_created += 1

        return {
            "success": True,
            "gathering_id": gathering.id,
            "number_created": number_created,
            "existing_count": existing_count,
        }

    @staticmethod
    def extend_attending_meet_if_needed(attendance):
        """
        Extends AttendingMeet finish date using meet.infos['default_attendingmeet_in_weeks'] (default 53 weeks)
        if attendingmeet was expired, or creates a new AttendingMeet if none exists.
        """
        if attendance and attendance.category_id != Attendee.SCHEDULED_CATEGORY:  # Attended / Checked in
            gathering = attendance.gathering
            if gathering and gathering.meet and gathering.finish:
                weeks = (
                    gathering.meet.infos.get("default_attendingmeet_in_weeks", 53)
                    if isinstance(gathering.meet.infos, dict)
                    else 53
                )
                default_finish = Utility.now_with_timezone() + timedelta(weeks=weeks)
                target_finish = max(gathering.finish, default_finish)

                attending_meet = AttendingMeet.objects.filter(
                    attending=attendance.attending,
                    meet=gathering.meet,
                    is_removed=False,
                ).order_by('-finish').first()
                if attending_meet:
                    updated_fields = []
                    if attending_meet.finish and attending_meet.finish < gathering.finish:
                        attending_meet.finish = target_finish
                        updated_fields.append('finish')
                    if attending_meet.start and gathering.start and attending_meet.start > gathering.start:
                        attending_meet.start = gathering.start
                        updated_fields.append('start')
                    if updated_fields:
                        updated_fields.append('modified')
                        attending_meet.save(update_fields=updated_fields)
                        return attending_meet
                else:
                    scheduled_cat = (
                        Category.objects.filter(id=Attendee.SCHEDULED_CATEGORY).first()
                        or Category.objects.filter(id=1).first()
                    )
                    character = (
                        attendance.character
                        if attendance.character and attendance.character.assembly_id == gathering.meet.assembly_id
                        else (gathering.meet.major_character or Character.objects.filter(assembly=gathering.meet.assembly).first())
                    )
                    if character and scheduled_cat:
                        attending_meet = AttendingMeet.objects.create(
                            attending=attendance.attending,
                            meet=gathering.meet,
                            character=character,
                            category=scheduled_cat,
                            start=gathering.start or Utility.now_with_timezone(),
                            finish=target_finish,
                        )
                        return attending_meet
        return None


