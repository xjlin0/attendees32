import time

from django.contrib.auth.mixins import LoginRequiredMixin
from django.db.models import Q
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.viewsets import ReadOnlyModelViewSet

from attendees.users.authorization.access import organization_addresses
from attendees.whereabouts.serializers import AddressSerializer


class ApiAllAddressViewSet(LoginRequiredMixin, ReadOnlyModelViewSet):
    """
    API endpoint that allows Address of the places of the organization to be viewed.
    """

    serializer_class = AddressSerializer

    def get_queryset(self, **kwargs):
        """
        Todo: crazy params parsed as tuple, add JSON.stringify() on ajax does not help,
        check if args[i] = JSON.stringify(loadOptions[i]) help
        :param kwargs:
        :return:
        """
        if self.request.user.organization:
            address_id = self.request.query_params.get("id", None)
            keywords = (self.request.query_params.get("searchValue", ""),)
            keyword = "".join(map(str, keywords))

            if address_id:
                return organization_addresses(self.request.user).filter(pk=address_id)
            else:
                return organization_addresses(self.request.user).filter(
                    Q(street_number__icontains=keyword)
                    | Q(route__icontains=keyword)
                    | Q(raw__icontains=keyword)
                    | Q(name__icontains=keyword)
                )

        else:
            time.sleep(2)
            raise AuthenticationFailed(
                detail="Have your account assigned an organization?"
            )


api_all_address_view_set = ApiAllAddressViewSet
