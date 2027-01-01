from django.contrib.admin.apps import AdminConfig


class AttendeesAdminConfig(AdminConfig):
    default_site = "attendees.users.authorization.admin_site.AttendeesAdminSite"
