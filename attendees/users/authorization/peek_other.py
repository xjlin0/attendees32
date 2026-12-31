from django.core.exceptions import ValidationError

from attendees.persons.models import Attendee
from attendees.users.authorization.access import visible_attendees


class PeekOther:
    @staticmethod
    def get_attendee_or_self(current_user, attendee_id):
        """
        The attendee asked for when the user may see them: anyone in the organization for data_admins and counselors,
        those they schedule (such as their kids) for others. The user's own attendee otherwise.
        """
        attendee = current_user.attendee if hasattr(current_user, 'attendee') else None
        if attendee_id is not None:
            candidates = (
                Attendee.objects.filter(division__organization=current_user.organization)
                if current_user.privileged()
                else visible_attendees(current_user)
            )
            try:
                attendee = candidates.filter(pk=attendee_id).first() or attendee
            except (ValueError, ValidationError):  # not an id
                pass
        return attendee
