from rest_framework.authtoken.models import Token
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated


def is_token_request(request):
    """Whether a server-to-server client (such as Tally) is calling, not a browser session."""
    return isinstance(request.auth, Token)


class TokenReadOnly(BasePermission):
    """
    Token clients may read but never write. It looks at how the request was
    authenticated, so no change to groups or organization infos can widen it.
    """

    message = "API tokens have read-only access to meets, gatherings and attendances."

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or not is_token_request(request)


def limit_to_token_meets(request, queryset, meet_prefix=""):
    """
    For token clients, keep only what belongs to meets whose allowed_groups name
    one of the caller's groups. Browser sessions are left as they were.
    """
    if not is_token_request(request):
        return queryset
    group_names = list(request.user.groups.values_list("name", flat=True))
    if not group_names:
        return queryset.none()
    return queryset.filter(**{f"{meet_prefix}infos__allowed_groups__has_any_keys": group_names})


class MeetScopedMixin:
    """
    For viewsets serving meets, or records hanging off a meet: everyone stays in
    their own organization, and token clients only read the meets granted to them.

    ``meet_prefix`` is the lookup from the viewset's model to its meet.
    """

    permission_classes = [IsAuthenticated, TokenReadOnly]
    meet_prefix = ""

    def limit_to_caller(self, queryset):
        queryset = queryset.filter(
            **{f"{self.meet_prefix}assembly__division__organization": self.request.user.organization}
        )
        return limit_to_token_meets(self.request, queryset, self.meet_prefix)

    def filter_queryset(self, queryset):
        return self.limit_to_caller(super().filter_queryset(queryset))
