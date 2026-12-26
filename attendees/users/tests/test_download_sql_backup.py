import gzip
import subprocess

import pytest
from django.contrib.messages import get_messages
from django.urls import reverse

pytestmark = pytest.mark.django_db

PASSWORD = "password"  # pytest-django's for admin_user


def download(client, pwd=PASSWORD):
    return client.post(reverse("admin:download_sql_backup"), {"pwd": pwd})


def test_the_backup_is_a_dump_of_the_database(admin_client):
    """Runs the real pg_dump, so it also fails when the image's PostgreSQL client is older than the server."""
    response = download(admin_client)

    assert response.status_code == 200, [str(message) for message in get_messages(response.wsgi_request)]
    assert response["Content-Type"] == "application/gzip"
    assert response["Content-Disposition"].endswith('.sql.gz"')
    sql = gzip.decompress(b"".join(response.streaming_content)).decode()
    assert "CREATE TABLE public.users_user " in sql
    assert "PostgreSQL database dump complete" in sql


@pytest.mark.parametrize("failure", [
    subprocess.CalledProcessError(1, "pg_dump", stderr=b"aborting because of server version mismatch"),
    FileNotFoundError("aborting because of server version mismatch"),
])
def test_a_failed_dump_is_reported_and_not_downloaded(admin_client, monkeypatch, failure):
    def fail(*args, **kwargs):
        raise failure

    monkeypatch.setattr("attendees.users.admin.subprocess.run", fail)
    response = download(admin_client)

    assert response.status_code == 302
    assert response.url == reverse("admin:users_user_changelist")
    [message] = [str(message) for message in get_messages(response.wsgi_request)]
    assert "nothing was downloaded" in message
    assert "server version mismatch" in message


def test_a_wrong_password_downloads_nothing(admin_client):
    response = download(admin_client, pwd="wrong")
    assert response.status_code == 302
    assert "Content-Disposition" not in response
