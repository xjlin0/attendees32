# from django.contrib.postgres.fields.jsonb import JSONField
import pghistory
from django.contrib.postgres.indexes import GinIndex
from django.db import models
import django.utils.timezone
import model_utils.fields
from model_utils.models import SoftDeletableModel, TimeStampedModel
from private_storage.fields import PrivateFileField
from private_storage.storage.files import PrivateFileSystemStorage

from . import Utility


class FolkAttendee(TimeStampedModel, SoftDeletableModel):
    id = models.BigAutoField(
        auto_created=True, primary_key=True, serialize=False, verbose_name="ID"
    )
    folk = models.ForeignKey(
        "persons.Folk", null=False, blank=False, on_delete=models.CASCADE
    )
    attendee = models.ForeignKey(
        "persons.Attendee", null=False, blank=False, on_delete=models.CASCADE
    )
    role = models.ForeignKey(
        "persons.Relation",
        related_name="role",
        null=False,
        blank=False,
        on_delete=models.SET(0),
        verbose_name="attendee is",
        help_text="[Title] the family role of the attendee?",
    )
    display_order = models.SmallIntegerField(
        default=1,
        blank=False,
        null=False,
        db_index=True,
        help_text="0 will be first family",
    )  # In current Attendee update page, FamilyAttendee order by created of family
    start = models.DateField(null=True, blank=True, help_text="date joining folk")
    finish = models.DateField(null=True, blank=True, help_text="date leaving folk")
    file = PrivateFileField(
        "file", blank=True, null=True, upload_to="folk_attendee_file"
    )  # https://github.com/edoburu/django-private-storage
    infos = models.JSONField(
        null=True,
        blank=True,
        default=Utility.relationship_infos,
        help_text='Example: {"show_secret": {"attendee1id": true, "attendee2id": false}}. Please keep {} here even no '
        "data",
    )  # compare to NoteAdmin

    def __str__(self):
        return "%s %s %s" % (self.folk, self.role, self.attendee)

    class Meta:
        db_table = "persons_folk_attendees"
        ordering = ("display_order",)
        constraints = [
            models.UniqueConstraint(
                fields=["folk", "attendee"],
                condition=models.Q(is_removed=False),
                name="folk_attendee",
            )
        ]
        indexes = [
            GinIndex(
                fields=["infos"],
                name="folkattendee_infos_gin",
            ),
        ]


class FolkAttendeesHistory(pghistory.create_event_model(
    FolkAttendee,
    pghistory.InsertEvent('folkattendee.snapshot'),
    pghistory.UpdateEvent('folkattendee.snapshot'),
    pghistory.DeleteEvent('folkattendee.before_delete'),
    model_name='FolkAttendeesHistory',
    obj_field=pghistory.ObjForeignKey(related_name='history'),
)):
    pgh_id = models.BigAutoField(primary_key=True, serialize=False)
    pgh_created_at = models.DateTimeField(auto_now_add=True)
    pgh_label = models.TextField(help_text='The event label.')
    pgh_obj = models.ForeignKey(db_constraint=False, on_delete=models.deletion.DO_NOTHING, related_name='history', to='persons.folkattendee')
    id = models.BigIntegerField()
    created = model_utils.fields.AutoCreatedField(default=django.utils.timezone.now, editable=False, verbose_name='created')
    modified = model_utils.fields.AutoLastModifiedField(default=django.utils.timezone.now, editable=False, verbose_name='modified')
    is_removed = models.BooleanField(default=False)
    display_order = models.SmallIntegerField(default=1, help_text='0 will be first family')
    folk = models.ForeignKey(db_constraint=False, on_delete=models.deletion.DO_NOTHING, related_name='+', related_query_name='+', to='persons.folk')
    attendee = models.ForeignKey(db_constraint=False, on_delete=models.deletion.DO_NOTHING, related_name='+', related_query_name='+', to='persons.attendee')
    role = models.ForeignKey(db_constraint=False, help_text='[Title] the family role of the attendee?', on_delete=models.deletion.DO_NOTHING, related_name='+', related_query_name='+', to='persons.relation', verbose_name='attendee is')
    file = PrivateFileField(blank=True, null=True, storage=PrivateFileSystemStorage(), upload_to='folk_attendee_file', verbose_name='file')
    start = models.DateField(blank=True, help_text='date joining folk', null=True)
    finish = models.DateField(blank=True, help_text='date leaving folk', null=True)
    infos = models.JSONField(blank=True, default=Utility.relationship_infos, help_text='Example: {"show_secret": {"attendee1id": true, "attendee2id": false}}. Please keep {} here even no data', null=True)
    pgh_context = models.ForeignKey(db_constraint=False, null=True, on_delete=models.deletion.DO_NOTHING, related_name='+', to='pghistory.context')

    class Meta:
        db_table = 'persons_folk_attendeeshistory'
