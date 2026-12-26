import pghistory
from django.apps import AppConfig
from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.utils.translation import gettext_lazy as _


class UsersConfig(AppConfig):
    name = "attendees.users"
    verbose_name = _("Users")

    def ready(self):
        user_model = get_user_model()
        group_model = django_apps.get_model("auth.Group", require_ready=False)
        emailaddress_model = django_apps.get_model("account.EmailAddress", require_ready=False)
        emailconfirmation_model = django_apps.get_model("account.EmailConfirmation", require_ready=False)
        auth_permission_model = django_apps.get_model("auth.Permission", require_ready=False)
        user_model._meta.get_field('email')._unique = True

        @pghistory.track(
            pghistory.InsertEvent('group.snapshot'),
            pghistory.UpdateEvent('group.snapshot'),
            pghistory.DeleteEvent('group.before_delete'),
            model_name='GroupsHistory',
            obj_field=pghistory.ObjForeignKey(related_name='history'),
            app_label='users',
        )
        class GroupProxy(group_model):
            class Meta:
                proxy = True

        @pghistory.track(  # Track events to permission group relationships
            pghistory.InsertEvent('permission.add'),
            pghistory.DeleteEvent('permission.remove'),
            model_name='GroupPermissionsHistory',
            obj_field=None,
            app_label='users',
        )
        class GroupPermissionProxy(group_model.permissions.through):
            class Meta:
                proxy = True

        @pghistory.track(  # Track events to user group relationships
            pghistory.InsertEvent('group.add'),
            pghistory.DeleteEvent('group.remove'),
            model_name='UserGroupsHistory',
            obj_field=None,
            app_label='users',
        )
        class UserGroupProxy(user_model.groups.through):
            class Meta:
                proxy = True

        @pghistory.track(
            pghistory.InsertEvent('permission.snapshot'),
            pghistory.UpdateEvent('permission.snapshot'),
            pghistory.DeleteEvent('permission.before_delete'),
            model_name='PermissionsHistory',
            obj_field=pghistory.ObjForeignKey(related_name='history'),
            app_label='users',
        )
        class PermissionProxy(auth_permission_model):
            class Meta:
                proxy = True

        @pghistory.track(  # Track events to user group relationships
            pghistory.InsertEvent('user_permission.add'),
            pghistory.DeleteEvent('user_permission.remove'),
            model_name='UserPermissionsHistory',
            obj_field=None,
            app_label='users',
        )
        class UserPermissionProxy(user_model.user_permissions.through):
            class Meta:
                proxy = True

        @pghistory.track(
            pghistory.InsertEvent('emailaddress.snapshot'),
            pghistory.UpdateEvent('emailaddress.snapshot'),
            pghistory.DeleteEvent('emailaddress.before_delete'),
            model_name='EmailAddressHistory',
            obj_field=pghistory.ObjForeignKey(related_name='history'),
            app_label='users',
        )
        class EmailAddressProxy(emailaddress_model):
            class Meta:
                proxy = True

        @pghistory.track(
            pghistory.InsertEvent('emailconfirmation.snapshot'),
            pghistory.UpdateEvent('emailconfirmation.snapshot'),
            pghistory.DeleteEvent('emailconfirmation.before_delete'),
            model_name='EmailConfirmationHistory',
            obj_field=pghistory.ObjForeignKey(related_name='history'),
            app_label='users',
        )
        class EmailConfirmationProxy(emailconfirmation_model):
            class Meta:
                proxy = True

        try:
            import attendees.users.signals  # noqa F401
        except ImportError:
            pass
