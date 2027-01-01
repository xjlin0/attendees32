import pytest
from rest_framework.exceptions import ValidationError
from unittest.mock import patch, MagicMock
from attendees.persons.serializers.attendingmeet_etc_serializer import AttendingMeetEtcSerializer

@pytest.mark.django_db
class TestAttendingMeetEtcSerializer:
    @patch('attendees.persons.serializers.attendingmeet_etc_serializer.AttendingMeet')
    def test_create(self, mock_attending_meet):
        mock_attending_meet._base_manager.filter.return_value.exists.return_value = False
        
        serializer = AttendingMeetEtcSerializer()
        serializer._kwargs = {"data": {"id": 1}}
        
        result = serializer.create({"start": "2021-01-01"})
        
        mock_attending_meet.objects.create.assert_called_once_with(start="2021-01-01")
        assert result == mock_attending_meet.objects.create.return_value

    @patch('attendees.persons.serializers.attendingmeet_etc_serializer.AttendingMeet')
    def test_create_does_not_overwrite_the_row_of_a_taken_id(self, mock_attending_meet):
        mock_attending_meet._base_manager.filter.return_value.exists.return_value = True

        serializer = AttendingMeetEtcSerializer()
        serializer._kwargs = {"data": {"id": 1}}

        with pytest.raises(ValidationError):
            serializer.create({"start": "2021-01-01"})

        mock_attending_meet.objects.create.assert_not_called()

    def test_update(self):
        instance = MagicMock()
        instance.meet = MagicMock()
        instance.infos = {"existing": "value"}
        
        serializer = AttendingMeetEtcSerializer()
        data = {
            "start": "2021-01-01",
            "infos": {"new": "value"}
        }
        
        result = serializer.update(instance, data)
        
        assert instance.start == "2021-01-01"
        assert instance.infos == {"existing": "value", "new": "value"}
        instance.meet.save.assert_called_once()
        instance.save.assert_called_once()

    @patch('attendees.occasions.models.Attendance.objects.filter')
    def test_update_updates_future_attendances(self, mock_attendance_filter):
        mock_qs = MagicMock()
        mock_attendance_filter.return_value = mock_qs

        instance = MagicMock()
        instance.meet = MagicMock()
        instance.infos = {}
        instance.team = MagicMock(id=5)
        instance.character = MagicMock(id=10)

        serializer = AttendingMeetEtcSerializer()
        data = {
            "team": instance.team,
            "character": instance.character,
        }

        result = serializer.update(instance, data)

        instance.save.assert_called_once()
        mock_attendance_filter.assert_called_once()
        mock_qs.update.assert_called_once_with(team=instance.team, character=instance.character)
