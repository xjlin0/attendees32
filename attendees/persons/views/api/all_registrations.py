from django.contrib.auth.mixins import LoginRequiredMixin
from rest_framework import viewsets
from rest_framework.exceptions import PermissionDenied

from attendees.persons.models import Registration, Utility
from attendees.persons.serializers import RegistrationSerializer
from attendees.users.authorization.access import visible_attendees


class ApiAllRegistrationsViewsSet(LoginRequiredMixin, viewsets.ModelViewSet):
    """
    API endpoint that allows Registration to be viewed or edited by pk or by single assembly and registrant.
    Limited to the organization, and to registrants the user may see.
    """

    serializer_class = RegistrationSerializer

    def get_queryset(self):
        registration_id = self.kwargs.get("pk")

        user = self.request.user
        if not user.organization:
            return Registration.objects.none()
        registrations = Registration.objects.filter(assembly__division__organization=user.organization)
        if not user.can_see_all_organizational_meets_attendees():
            registrations = registrations.filter(registrant__in=visible_attendees(user))

        if registration_id:
            return registrations.filter(pk=registration_id)
        else:
            assembly = Utility.presence(self.request.query_params.get("assembly"))
            filters = {
                'registrant': Utility.presence(self.request.query_params.get("registrant")),
            }  # None is a valid value since it's null=True
            if assembly:
                filters['assembly'] = assembly
            return registrations.filter(**filters)

    def require_visible_registrant(self, serializer):
        user = self.request.user
        if not user.organization:
            raise PermissionDenied(detail="Not allowed to register without an organization")
        assembly = serializer.validated_data.get("assembly", getattr(serializer.instance, "assembly", None))
        if assembly is None or assembly.division.organization_id != user.organization_id:
            raise PermissionDenied(detail="Not allowed to register for an assembly outside your organization")
        registrant = serializer.validated_data.get("registrant", getattr(serializer.instance, "registrant", None))
        if user.can_see_all_organizational_meets_attendees():
            if registrant is not None and registrant.division.organization_id != user.organization_id:
                raise PermissionDenied(detail="Not allowed to register for an attendee outside your organization")
            return
        if registrant is None or not visible_attendees(user).filter(pk=registrant.pk).exists():
            raise PermissionDenied(detail="Not allowed to register for that attendee")

    def perform_create(self, serializer):
        self.require_visible_registrant(serializer)
        serializer.save()

    def perform_update(self, serializer):
        self.require_visible_registrant(serializer)
        serializer.save()


api_all_registrations_viewset = ApiAllRegistrationsViewsSet
