import re
import sys
import base64

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from datetime import datetime, timedelta, timezone
from itertools import groupby
from operator import itemgetter
from collections import defaultdict

import pghistory
import pytz
from django.conf import settings
from django.contrib.admin.utils import unquote
from django.contrib.auth import get_user_model
from django.contrib.contenttypes.models import ContentType

# from schedule.models.events import EventRelation
from partial_date import PartialDate
from rest_framework.exceptions import ValidationError as ApiValidationError


class PgHistoryPage:
    object_history_template = 'pghistory_template.html'

    def history_view(self, request, object_id, extra_context=None):
        """
        Adds additional context for the custom history template.
        """
        extra_context = extra_context or {}
        try:
            target_obj = self.model(pk=unquote(object_id))
            events = list(
                pghistory.models.Events.objects
                .tracks(target_obj)
                .order_by("pgh_created_at")
            )
            user_ids = {
                e.pgh_context.get("user")
                for e in events
                if isinstance(e.pgh_context, dict) and e.pgh_context.get("user")
            }
            valid_ids = [int(uid) for uid in user_ids if str(uid).isdigit()]
            if valid_ids:
                User = get_user_model()
                users = {
                    u.pk: u
                    for u in User.objects.filter(pk__in=valid_ids)
                }
                for e in events:
                    uid = e.pgh_context.get("user") if isinstance(e.pgh_context, dict) else None
                    try:
                        e.context_user = users.get(int(uid)) if uid is not None else None
                    except (ValueError, TypeError):
                        e.context_user = None
            else:
                for e in events:
                    e.context_user = None

            extra_context['object_history'] = events
        except Exception:
            extra_context.setdefault('object_history', [])

        return super().history_view(
            request, object_id, extra_context=extra_context
        )



class AttendanceBatchCreateResult(object):
    # class Meta:
    #     pass

    def __init__(self, **kwargs):
        for field in ("number_created", "begin", "end", "meet_slug"):
            setattr(self, field, kwargs.get(field, None))


class GatheringBatchCreateResult(object):
    # class Meta:
    #     pass

    def __init__(self, **kwargs):
        for field in ("number_created", "begin", "end", "meet_slug", "duration"):
            setattr(self, field, kwargs.get(field, None))


class Utility:

    # @property
    # def iso_updated_at(self):
    #     return self.updated.isoformat()

    @property
    def all_notes(self):  # return self.notes.all()
        return self.notes.all() if callable(getattr(self, "notes", None)) else []

    @staticmethod
    def pgh_default_sql(history_table_name, table_comment='pgh_obj_id is indexed id/pk', index_on_id=False, original_model_table=''):
        if not original_model_table:
            original_model_table = history_table_name.replace('history', '')

        results = f"""
                ALTER TABLE {history_table_name} ALTER COLUMN pgh_created_at SET DEFAULT CURRENT_TIMESTAMP;
                COMMENT ON TABLE {history_table_name} IS 'History table: {table_comment} of {original_model_table}';
                """
        if index_on_id:
            results += f"""CREATE INDEX idx_{history_table_name}_id ON {history_table_name}(id);"""
        return results

    @staticmethod
    def default_sql(table_name):
        return f"""
                ALTER TABLE {table_name} ALTER COLUMN created SET DEFAULT CURRENT_TIMESTAMP;
                ALTER TABLE {table_name} ALTER COLUMN modified SET DEFAULT CURRENT_TIMESTAMP;
                ALTER TABLE {table_name} ALTER COLUMN is_removed SET DEFAULT false;
               """

    @staticmethod
    def present_check(string):
        if string:
            return not string.isspace()
        return False

    @staticmethod
    def blank_check(string):
        if string:
            return string.isspace()
        return True

    @staticmethod
    def phone_number_formatter(raw_number_text):
        """
        only format US phone (with + sign totally 12 digit '+15101001111') as of now
        """
        if raw_number_text:
            return f'({raw_number_text[2:5]}){raw_number_text[5:8]}-{raw_number_text[8:12]}'
        else:
            return ''

    @staticmethod
    def normalize_phone_number(val):
        if not val or not isinstance(val, str):
            return val
        trimmed = val.strip()
        if not trimmed:
            return trimmed
        digits = re.sub(r"\D", "", trimmed)
        if len(digits) == 10:
            return f"+1{digits}"
        if len(digits) == 11 and digits.startswith("1"):
            return f"+{digits}"
        if trimmed.startswith("+") and len(digits) >= 7:
            return f"+{digits}"
        if len(digits) >= 10:
            return f"+1{digits[-10:]}"
        return trimmed

    @staticmethod
    def _contact_kind(key):
        """
        Extracts contact kind prefix without trailing digits, e.g. 'phone1' -> 'phone', 'email2' -> 'email'.
        """
        if not key or not isinstance(key, str):
            return ""
        return key.lower().rstrip("0123456789") or key.lower()

    @staticmethod
    def normalize_contact_value(kind, val):
        """
        Normalizes contact values for comparison and deduplication:
        - phone & whatsapp: normalize using normalize_phone_number
        - email: lowercase and strip
        - others: strip
        """
        if not val or not isinstance(val, str):
            return ""
        trimmed = val.strip()
        if not trimmed:
            return ""
        if kind in ("phone", "whatsapp"):
            return Utility.normalize_phone_number(trimmed)
        if kind == "email":
            return trimmed.lower()
        return trimmed

    @staticmethod
    def merge_contacts(existing_contacts=None, new_contacts=None):
        """
        Merges existing contacts and new contacts without losing data or creating duplicates.
        Groups values by kind (phone, email, whatsapp, line, wechat, etc.).
        Deduplicates values per kind using normalized values.
        Outputs strictly numbered keys: phone1, phone2, email1, email2... (no unnumbered keys).
        """
        existing = existing_contacts if isinstance(existing_contacts, dict) else {}
        incoming = new_contacts if isinstance(new_contacts, dict) else {}

        groups = {}
        seen_normalized = {}

        # 1. Existing contacts: collect non-empty values grouped by kind
        for k in sorted(existing.keys()):
            v = existing[k]
            if not v or not isinstance(v, str):
                continue
            v_str = v.strip()
            if not v_str:
                continue
            kind = Utility._contact_kind(k)
            if not kind:
                continue
            norm_v = Utility.normalize_contact_value(kind, v_str)
            if not norm_v:
                continue

            if kind not in groups:
                groups[kind] = []
                seen_normalized[kind] = set()

            if norm_v not in seen_normalized[kind]:
                seen_normalized[kind].add(norm_v)
                groups[kind].append(v_str)

        # 2. Incoming contacts: append values if not already in that kind's set
        for k in sorted(incoming.keys()):
            v = incoming[k]
            if not v or not isinstance(v, str):
                continue
            v_str = v.strip()
            if not v_str:
                continue
            kind = Utility._contact_kind(k)
            if not kind:
                continue
            norm_v = Utility.normalize_contact_value(kind, v_str)
            if not norm_v:
                continue

            if kind not in groups:
                groups[kind] = []
                seen_normalized[kind] = set()

            if norm_v not in seen_normalized[kind]:
                seen_normalized[kind].add(norm_v)
                final_val = norm_v if kind in ("phone", "whatsapp") else v_str
                groups[kind].append(final_val)

        # 3. Construct result dictionary strictly with numbered keys
        result = {}
        for kind in sorted(groups.keys()):
            for idx, val in enumerate(groups[kind], 1):
                result[f"{kind}{idx}"] = val

        return result

    @staticmethod
    def deep_merge_attendee_infos(existing_infos=None, new_infos=None, current_user_attendee_id=None):
        """
        Safely merges existing attendee infos with new infos.
        - contacts: merged and deduplicated by kind with strictly numbered keys.
        - fixed: shallow updated with non-empty incoming values.
        - emergency_contacts: merged dictionary without wiping existing keys.
        - names: shallow updated with non-empty incoming values.
        - updating_attendees: records modifier attendee id and timestamp.
        """
        existing = dict(existing_infos) if isinstance(existing_infos, dict) else {}
        incoming = dict(new_infos) if isinstance(new_infos, dict) else {}

        # Merge contacts
        merged_contacts = Utility.merge_contacts(
            existing.get("contacts"),
            incoming.get("contacts"),
        )
        if merged_contacts:
            existing["contacts"] = merged_contacts

        # Merge fixed (food_pref, mobility, insurer, grade, etc.)
        existing_fixed = dict(existing.get("fixed", {})) if isinstance(existing.get("fixed"), dict) else {}
        incoming_fixed = incoming.get("fixed", {}) if isinstance(incoming.get("fixed"), dict) else {}
        for k, v in incoming_fixed.items():
            if v not in (None, ""):
                existing_fixed[k] = v
        if existing_fixed:
            existing["fixed"] = existing_fixed

        # Merge emergency_contacts
        existing_ec = dict(existing.get("emergency_contacts", {})) if isinstance(existing.get("emergency_contacts"), dict) else {}
        incoming_ec = incoming.get("emergency_contacts", {}) if isinstance(incoming.get("emergency_contacts"), dict) else {}
        existing_ec.update(incoming_ec)
        if existing_ec:
            existing["emergency_contacts"] = existing_ec

        # Merge names
        existing_names = dict(existing.get("names", {})) if isinstance(existing.get("names"), dict) else {}
        incoming_names = incoming.get("names", {}) if isinstance(incoming.get("names"), dict) else {}
        for k, v in incoming_names.items():
            if v not in (None, ""):
                existing_names[k] = v
        if existing_names:
            existing["names"] = existing_names

        # Updating attendees
        if current_user_attendee_id:
            existing.setdefault("updating_attendees", {})[str(current_user_attendee_id)] = Utility.now_with_timezone().isoformat()

        return existing

    @staticmethod
    def user_infos():
        return {"settings": {}}

    @staticmethod
    def default_infos():
        return {"fixed": {}, "contacts": {}}

    @staticmethod
    def organization_infos():
        return {
            "acronym": "change me in infos",
            "default_time_zone": settings.CLIENT_DEFAULT_TIME_ZONE,
            "settings": {
                "default_directory_meet": None,
                "default_member_meet": None,
                "default_visitor_meet": None,
                "attendee_to_attending": True,
                "past_category_to_attendingmeet_meet": {},
                "attendingmeet_pdf_export_groups": {},
            },
            "grade_converter": [],
            "all_access_assemblies": [],
            "groups_see_all_meets_attendees": [],
            "contacts": {},
            "counselor": [],
            "coworker": [],
            "data_admins": [],
        }

    @staticmethod
    def attendee_infos():
        return {
            "names": {},
            "fixed": {
                "mobility": 2,
            },  # also for food_pref and grade, etc
            "contacts": {},
            "emergency_contacts": {},
            "progressions": {},
            "schedulers": {},
            "updating_attendees": {},
        }

    @staticmethod
    def folk_infos():
        return {
            "print_directory": False,
        }

    @staticmethod
    def meet_infos():
        return {
            'allowed_models': ['gathering', 'attendingmeet', 'attendance', 'eventrelation'],  # suppress believe/baptize meets shows up in attendances, etc.
            'allowed_groups': [],
            'default_attendingmeet_in_weeks': 99999,  # 1886 years, for setting new attendingmeet's finish
            "automatic_creation": {
              "Gathering": True,
              "Attendance": True
            },
            "default_time_zone": settings.CLIENT_DEFAULT_TIME_ZONE,
            "gathering_infos": {},
            "attendance": {},
            "signature_required_at": None,
        }

    @staticmethod
    def relationship_infos():
        return {
            "show_secret": {},
            "updating_attendees": {},
            "comment": None,
            "body": None,
        }

    @staticmethod
    def add_update_attendee_in_infos(instance, requester_attendee_id):
        if requester_attendee_id:
            infos = instance.infos or Utility.relationship_infos()
            if infos.get('updating_attendees'):
                infos['updating_attendees'][requester_attendee_id] = Utility.now_with_timezone().isoformat()
            else:
                infos['updating_attendees'] = {requester_attendee_id: Utility.now_with_timezone().isoformat()}
            instance.infos = infos
            instance.save()

    @staticmethod
    def forever():  # 1923 years from now
        return datetime.now(timezone.utc) + timedelta(weeks=99999)

    @staticmethod
    def now_with_timezone(delta=timedelta(weeks=0)):
        return datetime.now(timezone.utc) + delta

    @staticmethod
    def today_string(format_string='%Y-%m-%d'):
        return datetime.now(pytz.timezone(settings.CLIENT_DEFAULT_TIME_ZONE)).strftime(format_string)

    @staticmethod
    def is_truthy(value):
        converter = defaultdict(lambda: False)
        converter['1'] = True
        converter[1] = True
        converter['True'] = True
        converter[True] = True
        converter['true'] = True
        return converter[value]

    @staticmethod
    def presence(string, default_when_none=None):
        if not string:
            return default_when_none
        else:
            if isinstance(string, PartialDate):
                return string
            if string.isspace():
                return default_when_none
            else:
                return string.strip()

    @staticmethod
    def reformat_partial_date(
        date_text,
        error_context='',
    ):
        parsed_date = None
        if date_text and isinstance(date_text, str):
            date_text = date_text.strip().strip("'").replace('*', '1').strip("/").replace('//', '/')
            if date_text.count("/") == 2:
                month, day, year = date_text.split('/')
                year = year if len(year) > 3 else (f'20{year}' if int(year) < 23 else f'19{year}')
                try:
                    PartialDate.parseDate(f'{year}-{month}-{day}')
                    parsed_date = f'{year}-{month}-{day}'
                except ValidationError:
                    print("\nCannot parse date for date_text: ", date_text, error_context)
            if date_text.count("/") == 1:
                month, year = date_text.split('/')
                year = year if len(year) > 3 else (f'20{year}' if int(year) < 23 else f'19{year}')
                try:
                    PartialDate.parseDate(f'{year}-{month}')
                    parsed_date = f'{year}-{month}'
                except ValidationError:
                    print("\nCannot parse date for date_text: ", date_text, error_context)
            if date_text.count("/") < 1:
                year = date_text if len(date_text) > 3 else (f'20{date_text}' if int(date_text) < 23 else f'19{date_text}')
                try:
                    PartialDate.parseDate(year)
                    parsed_date = year
                except ValidationError:
                    print("\nCannot parse date for date_text: ", date_text, error_context)
        return parsed_date

    @staticmethod
    def parsedate_or_now(
        date_text,
        default_format="%Y-%m-%d",
        default_timezone=pytz.timezone(settings.CLIENT_DEFAULT_TIME_ZONE),
        default_date=None,
        error_context='',
    ):
        parsed_date = default_date if default_date else Utility.now_with_timezone()
        non_decimal = re.compile(r'[^\d\-/]+')
        if date_text and isinstance(date_text, str):
            if date_text.count("/") == 2 and default_format.count("-") == 2:
                default_format = "%m/%d/%Y"
            try:
                parsing_datetime = datetime.strptime(
                    non_decimal.sub('', date_text.strip().strip("'").strip("/")).replace('//', '/'), default_format
                )
                parsed_date = parsing_datetime.astimezone(default_timezone)
            except:
                print("\nCannot parse date for date_text: ", date_text, error_context)

        return parsed_date

    @staticmethod
    def boolean_or_datetext_or_original(original_value, strip_first=True):
        boolean_converter = {
            "TRUE": True,
            "FALSE": False,
            "1": True,
            "0": False,
            1: True,
            0: False,
        }

        if isinstance(original_value, str):
            value = original_value.strip().strip("'").replace('*', '1').replace('//', '/') if strip_first else original_value.replace('//', '/')
            if value.upper() in boolean_converter:
                return boolean_converter.get(value.upper())
            else:
                try:
                    if value.count("/") == 2:
                        if len(value.split("/")[-1]) > 2:
                            return datetime.strptime(value, "%m/%d/%Y").strftime(
                                "%Y-%m-%d"
                            )
                        else:
                            return datetime.strptime(value, "%m/%d/%y").strftime(
                                "%Y-%m-%d"
                            )
                    else:
                        return value
                except ValueError:
                    return value
        else:
            return boolean_converter.get(original_value) if original_value in boolean_converter else original_value

    @staticmethod
    def underscore(
        word,
    ):  # https://inflection.readthedocs.io/en/latest/_modules/inflection.html
        word = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", word)
        word = re.sub(r"([a-z\d])([A-Z])", r"\1_\2", word)
        word = word.replace("-", "_")
        return word.lower()

    _model_cache = {}

    @classmethod
    def get_model_by_name(cls, model_name):
        if not model_name:
            return None
        name = model_name.lower()
        if not cls._model_cache:
            from django.apps import apps
            for m in apps.get_models():
                cls._model_cache[m._meta.model_name.lower()] = m
        return cls._model_cache.get(name)

    @classmethod
    def batch_preload_object_names(cls, instances, method_name='description'):
        """
        Batch-queries and populates `_location_name` for a collection of instances (e.g. Events)
        in a single query per model type (Direction B: no global cache, scoped to this request).
        """
        needed = {}
        for inst in instances:
            field_val = getattr(inst, method_name, None)
            if field_val and '#' in field_val and not hasattr(inst, '_location_name'):
                parts = field_val.split("#", 1)
                if len(parts) == 2 and parts[0]:
                    needed.setdefault(parts[0].lower(), []).append((parts[1], inst))

        for model_name, pairs in needed.items():
            model_cls = cls.get_model_by_name(model_name)
            if not model_cls:
                continue
            ids = list({p[0] for p in pairs})
            qs = model_cls.objects.filter(pk__in=ids)
            if model_name == 'room' and hasattr(model_cls, 'suite'):
                qs = qs.select_related('suite__property')
            elif model_name == 'suite' and hasattr(model_cls, 'property'):
                qs = qs.select_related('property')

            name_map = {str(obj.pk): str(obj).strip() for obj in qs}
            for obj_id, inst in pairs:
                inst._location_name = name_map.get(str(obj_id))

    @classmethod
    def get_object_name(cls, instance, method_name='description', object_field=None):
        if hasattr(instance, '_location_name') and method_name == 'description' and object_field is None:
            return instance._location_name

        instance_field = getattr(instance, method_name, None)
        if instance_field and '#' in instance_field:
            parts = instance_field.split("#", 1)
            if len(parts) == 2 and parts[0]:
                model_name, object_id = parts
                model_cls = cls.get_model_by_name(model_name)
                if model_cls:
                    qs = model_cls.objects.filter(pk=object_id)
                    if model_name == 'room' and hasattr(model_cls, 'suite'):
                        qs = qs.select_related('suite__property')
                    elif model_name == 'suite' and hasattr(model_cls, 'property'):
                        qs = qs.select_related('property')

                    target = qs.first()
                    if target:
                        if object_field:
                            return getattr(target, object_field)
                        else:
                            return str(target).strip()
        return None

    def update_or_create_last(
        klass,
        order_key="pk",
        update=True,
        defaults={},
        filters={},
        exception_save=False,
        excpetion_print_data=False,
    ):
        """
        Similar to update_or_create(), it'll search by the filters dictionary, get the last by
        order_by, update its values specified by defaults dictionary, return created and obj

        :param order_key: order by condition.
        :param update: boolean: do you want to update the object if any matched?
        :param defaults: new values will be updated to the matched object
        :param filters:
        :param exception_save: resave in the exception block, internally used only for import debug
        :return: tuple of updated/created object, created boolean
        """
        obj = klass.objects.filter(**filters).order_by(order_key).last()
        created = False
        try:
            if obj:
                if update and defaults:
                    for key, value in defaults.items():
                        setattr(obj, key, value)
                    obj.save()
            else:
                filters.update(defaults)
                obj = klass(**filters)
                created = True
                obj.save()
        except Exception as e:
            exc_type, exc_obj, exc_tb = sys.exc_info()
            print(
                f"\nbug: Sending id instead of instance? Utility.update_or_create_last() exception: {e} at line: {exc_tb.tb_lineno}"
            )
            print(f"and data of {klass} obj#{obj.id} has been saved (pk exist)")
            if excpetion_print_data:
                print(f"with defaults: {defaults} and obj: {obj}")
            # breakpoint()
            if exception_save:
                obj.save()
        return obj, created

    @staticmethod
    def transform_result(data, grouping):
        """
        Todo 20220610: This is grouping AFTER queryset, thus the count of items for each group is incorrect after paging.
        Todo 20220610: To make the count correct when grouping, the count needs to be query and grouped at db level
        """
        if grouping:
            grouping_data = []
            for c_title, items in groupby(data, itemgetter(grouping)):
                grouping_data.append({"key": c_title, "items": list(items)})
            return grouping_data

        else:
            return data

    @staticmethod
    def known_selector(selector, known):
        """
        A column chosen by the client to group by, whose values are sent back as they are: only one of the known ones.
        """
        if selector and str(selector).replace(".", "__") not in known:
            raise ApiValidationError({"group": f"Grouping by '{selector}' is not supported."})
        return selector

    SENSITIVE_QUERY_SEGMENTS = frozenset({
        "user",
        "users",
        "password",
        "authenticator",
        "authenticators",
        "auth_token",
        "emailaddress",
        "socialaccount",
        "socialtoken",
        "pasts",
        "past",
        "history",
        "pgh_context",
        "pgh_obj",
    })

    @staticmethod
    def queryable_path(selector):
        """
        The lookup path of a column chosen by the client to sort, filter or search by. Relations lead from any record
        to user accounts, credentials, audit histories, or private notes, so never allow traversing those segments.
        """
        path = str(selector).replace(".", "__")
        segments = path.split("__")
        if (
            not segments
            or any(not re.fullmatch(r"[A-Za-z0-9_]+", seg) for seg in segments)
            or Utility.SENSITIVE_QUERY_SEGMENTS & {seg.lower() for seg in segments}
        ):
            raise ApiValidationError({"selector": f"'{selector}' is not supported."})
        return path

    @staticmethod
    def group_count(group_column, counters):
        group_counts = []
        total_count = 0
        for group in counters:
            group_counts.append({'key': group.get(group_column), 'items': None, 'count': group.get('count')})
            total_count += group.get('count')
        return {'data': group_counts, 'totalCount': total_count}

    @staticmethod
    def printable(text):
        """For terminals: line breaks and control sequences in what users typed are shown, not obeyed."""
        return "".join(char if char.isprintable() else repr(char)[1:-1] for char in str(text))

    @staticmethod
    def bounded_int(value, default, lowest, highest):
        """The number a client sent, kept between the bounds; the default when it isn't a number."""
        try:
            number = int(value)
        except (TypeError, ValueError):
            number = default
        return max(lowest, min(number, highest))

    @staticmethod
    def base64_file(data, name_with_ext=None):  # https://stackoverflow.com/a/54274739
        _format, _img_str = data.split(';base64,')
        _name, ext_group = _format.split('/')
        if not name_with_ext:
            name = _name.split(":")[-1]
            ext = ext_group.split("+")[0]
            return ContentFile(base64.b64decode(_img_str), name='{}.{}'.format(name, ext))
        else:
            return ContentFile(base64.b64decode(_img_str), name='{}'.format(name_with_ext))

        return ContentFile(base64.b64decode(_img_str), name='{}.{}'.format(name, ext))

    # @property
    # def notes(self):
    #     return Note.objects.filter(
    # #       status=self.status,
    #         link_table=self._meta.db_table,
    #         link_id=self.id
    #     )
