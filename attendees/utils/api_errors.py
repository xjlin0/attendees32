import logging
from json import JSONDecodeError

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import set_rollback

logger = logging.getLogger(__name__)


def refused(data):
    """A 400 which, as those of DRF's own handler, leaves nothing of the request in the database."""
    set_rollback()
    return Response(data, status=status.HTTP_400_BAD_REQUEST)


def unexpected_error(view, exc):
    """
    The JSON answer to an exception DRF doesn't know. What it says is for the log: it can hold queries, paths or
    settings, so the client is only told that it failed.
    """
    if isinstance(exc, JSONDecodeError):
        return refused({"detail": "Malformed JSON in the request."})
    logger.error("Unhandled exception in %s", view.__class__.__name__, exc_info=exc)
    set_rollback()
    message = "Internal server error, please contact the administrator."
    return Response({"detail": message, "error": message}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
