import pytest
from unittest.mock import MagicMock, patch

from attendees.users.authorization.peek_other import PeekOther


class TestPeekOther:
    def test_get_attendee_or_self_with_no_attendee_id(self):
        current_user = MagicMock()
        current_user.attendee = "my_attendee"
        
        result = PeekOther.get_attendee_or_self(current_user, None)
        assert result == "my_attendee"

    def test_get_attendee_or_self_no_user_attendee(self):
        current_user = MagicMock(spec=[])  # no attendee attribute
        
        result = PeekOther.get_attendee_or_self(current_user, None)
        assert result is None

    @patch("attendees.users.authorization.peek_other.visible_attendees")
    @patch("attendees.users.authorization.peek_other.Attendee")
    def test_get_attendee_or_self_not_privileged(self, mock_attendee, mock_visible):
        current_user = MagicMock()
        current_user.attendee = "my_attendee"
        current_user.privileged.return_value = False
        mock_visible.return_value.filter.return_value.first.return_value = None

        result = PeekOther.get_attendee_or_self(current_user, "123")
        assert result == "my_attendee"
        mock_attendee.objects.filter.assert_not_called()

    @patch("attendees.users.authorization.peek_other.visible_attendees")
    def test_get_attendee_or_self_not_privileged_but_scheduling(self, mock_visible):
        current_user = MagicMock()
        current_user.attendee = "my_attendee"
        current_user.privileged.return_value = False
        mock_visible.return_value.filter.return_value.first.return_value = "my_kid"

        assert PeekOther.get_attendee_or_self(current_user, "123") == "my_kid"
        mock_visible.return_value.filter.assert_called_once_with(pk="123")

    @pytest.mark.parametrize("found, expected", [(None, "my_attendee"), ("other_attendee", "other_attendee")])
    @patch("attendees.users.authorization.peek_other.Attendee")
    def test_get_attendee_or_self_privileged(self, mock_attendee, found, expected):
        current_user = MagicMock()
        current_user.attendee = "my_attendee"
        current_user.privileged.return_value = True
        mock_attendee.objects.filter.return_value.filter.return_value.first.return_value = found

        assert PeekOther.get_attendee_or_self(current_user, "123") == expected
        mock_attendee.objects.filter.assert_called_once_with(division__organization=current_user.organization)
