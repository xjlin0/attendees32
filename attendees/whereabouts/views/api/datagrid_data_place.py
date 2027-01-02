from django.contrib.auth.mixins import LoginRequiredMixin
from django.contrib.contenttypes.models import ContentType
from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet
from rest_framework.exceptions import PermissionDenied

from attendees.persons.models import Attendee, Folk
from attendees.users.authorization.access import visible_attendees, visible_places
from attendees.whereabouts.models import Place
from attendees.whereabouts.serializers import PlaceSerializer
from attendees.whereabouts.services.coordinates_service import CoordinatesService


class ApiDatagridDataPlaceViewSet(
    LoginRequiredMixin, ModelViewSet
):  # from GenericAPIView
    """
    API endpoint that allows Place to be viewed or edited in Attendee update page with HTTP_X_TARGET_ATTENDEE_ID.
    """

    serializer_class = PlaceSerializer

    def _require_editable_subject(self, content_type, object_id, action_label):
        user = self.request.user
        if not user.organization or content_type is None or not object_id:
            raise PermissionDenied(detail=f"Not allowed to {action_label} {Place.__name__}")

        attendee_ct = ContentType.objects.get_for_model(Attendee)
        folk_ct = ContentType.objects.get_for_model(Folk)
        object_id_str = str(object_id)

        if user.can_see_all_organizational_meets_attendees():
            if content_type == attendee_ct:
                if not Attendee.objects.filter(
                    pk=object_id_str, division__organization=user.organization
                ).exists():
                    raise PermissionDenied(detail=f"Not allowed to {action_label} {Place.__name__}")
            elif content_type == folk_ct:
                if not Folk.objects.filter(
                    pk=object_id_str, division__organization=user.organization
                ).exists():
                    raise PermissionDenied(detail=f"Not allowed to {action_label} {Place.__name__}")
            return

        if content_type == attendee_ct:
            allowed = visible_attendees(user).filter(pk=object_id_str).exists()
        elif content_type == folk_ct:
            allowed = Folk.objects.filter(
                pk=object_id_str,
                division__organization=user.organization,
                attendees__in=visible_attendees(user),
                folkattendee__is_removed=False,
            ).exists()
        else:
            allowed = False

        if not allowed:
            raise PermissionDenied(detail=f"Not allowed to {action_label} {Place.__name__}")

    def retrieve(self, request, *args, **kwargs):
        place_id = self.kwargs.get("pk")
        place = visible_places(request.user).filter(pk=place_id).first()
        serializer = PlaceSerializer(place)
        return Response(serializer.data)

    def get_queryset(self):  # the attendee in the header tells nothing about whose place the url names
        return visible_places(self.request.user).filter(pk=self.kwargs.get("pk"))

    def update(self, request, *args, **kwargs):
        self._geocoding_notice = None
        response = super().update(request, *args, **kwargs)
        if getattr(self, "_geocoding_notice", None) and isinstance(response.data, dict):
            response.data["geocoding_error"] = self._geocoding_notice
        return response

    def create(self, request, *args, **kwargs):
        self._geocoding_notice = None
        response = super().create(request, *args, **kwargs)
        if getattr(self, "_geocoding_notice", None) and isinstance(response.data, dict):
            response.data["geocoding_error"] = self._geocoding_notice
        return response

    def perform_update(self, serializer):
        target_attendee = get_object_or_404(
            Attendee, pk=self.request.META.get("HTTP_X_TARGET_ATTENDEE_ID")
        )
        if self.request.user.privileged_to_edit(target_attendee.id):  # checked same org
            self._require_editable_subject(
                serializer.instance.content_type, serializer.instance.object_id, "update"
            )
            new_ct = serializer.validated_data.get("content_type", serializer.instance.content_type)
            new_oid = serializer.validated_data.get("object_id", serializer.instance.object_id)
            self._require_editable_subject(new_ct, new_oid, "update")
            instance = serializer.save()
            if instance.address and (instance.address.latitude is None or instance.address.longitude is None):
                success, reason = CoordinatesService.geocode_address(instance.address.id, return_details=True)
                if not success:
                    self._geocoding_notice = reason
            instance.subject.save(update_fields=['modified'])
            if instance.subject != target_attendee:
                target_attendee.save(update_fields=['modified'])
        else:
            raise PermissionDenied(
                detail=f"Not allowed to update {Place.__name__}"
            )

    def perform_create(self, serializer):  # privileged_to_edit also checking same org
        target_attendee = get_object_or_404(
            Attendee, pk=self.request.META.get("HTTP_X_TARGET_ATTENDEE_ID")
        )
        if self.request.user.privileged_to_edit(target_attendee.id):  # checked same org
            self._require_editable_subject(
                serializer.validated_data.get("content_type"),
                serializer.validated_data.get("object_id"),
                "create",
            )
            instance = serializer.save(organization=self.request.user.organization)
            if instance.address and (instance.address.latitude is None or instance.address.longitude is None):
                success, reason = CoordinatesService.geocode_address(instance.address.id, return_details=True)
                if not success:
                    self._geocoding_notice = reason
            instance.subject.save(update_fields=['modified'])
            if instance.subject != target_attendee:
                target_attendee.save(update_fields=['modified'])
        else:
            raise PermissionDenied(
                detail=f"Not allowed to create {Place.__name__}"
            )

    def perform_destroy(self, instance):
        target_attendee = get_object_or_404(
            Attendee, pk=self.request.META.get("HTTP_X_TARGET_ATTENDEE_ID")
        )
        if self.request.user.privileged_to_edit(target_attendee.id):  # checked same org
            self._require_editable_subject(instance.content_type, instance.object_id, "delete")
            subject = instance.subject
            instance.delete()
            subject.save(update_fields=['modified'])
            if subject != target_attendee:
                target_attendee.save(update_fields=['modified'])
        else:
            raise PermissionDenied(
                detail=f"Not allowed to delete {Place.__name__}"
            )


api_datagrid_data_place_viewset = ApiDatagridDataPlaceViewSet
