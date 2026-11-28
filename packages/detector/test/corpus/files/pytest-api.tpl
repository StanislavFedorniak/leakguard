import pytest

HEADERS = {"X-Api-Key": "<<secret:hex32:low>>"}


def test_login(client):
    response = client.post("/login", json={"user": "alice", "password": "correct horse battery staple"})
    assert response.status_code == 200
