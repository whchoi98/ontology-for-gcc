# tests/api/test_middleware_auth.py
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.config import settings
from api.middleware_auth import CognitoBearerAuth


def _client() -> TestClient:
    app = FastAPI()
    app.add_middleware(CognitoBearerAuth, exempt_paths=["/healthz"])

    @app.get("/healthz")
    def hz():
        return {"ok": True}

    @app.get("/api/private")
    def private():
        return {"ok": True}

    return TestClient(app)


@pytest.fixture
def cognito(monkeypatch):
    """Token verification on, with a pool and a client to verify against."""
    monkeypatch.setattr(settings, "demo_public_mode", False)
    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_TEST")
    monkeypatch.setattr(settings, "cognito_client_id", "test-client")


@patch("api.middleware_auth.requests.get")
def test_auth_rejects_missing_bearer(_mock_get, cognito):
    r = _client().get("/api/private")
    assert r.status_code == 401
    assert r.json() == {"error": "authentication required"}


@patch("api.middleware_auth.requests.get")
def test_auth_allows_exempt_paths(_mock_get, cognito):
    assert _client().get("/healthz").status_code == 200


@patch("api.middleware_auth.requests.get")
def test_a_bad_token_is_401_without_the_reason(mock_get, cognito):
    mock_get.return_value.json.return_value = {"keys": []}
    r = _client().get("/api/private", headers={"authorization": "Bearer not-a-jwt"})
    assert r.status_code == 401
    # Which check failed stays in the log.
    assert r.json() == {"error": "invalid token"}


@pytest.mark.parametrize("pool, client_id", [("", "test-client"), ("us-east-1_TEST", ""), ("", "")])
@patch("api.middleware_auth.requests.get")
def test_without_a_pool_or_client_the_api_answers_503(mock_get, monkeypatch, pool, client_id):
    # No default pool to fall back on: a token is never verified against a
    # pool the deployment did not name.
    monkeypatch.setattr(settings, "demo_public_mode", False)
    monkeypatch.setattr(settings, "cognito_user_pool_id", pool)
    monkeypatch.setattr(settings, "cognito_client_id", client_id)
    r = _client().get("/api/private", headers={"authorization": "Bearer anything"})
    assert r.status_code == 503
    assert r.json() == {"error": "authentication is not configured"}
    mock_get.assert_not_called()  # the JWKS of no pool was fetched


def test_demo_public_mode_lets_requests_through(monkeypatch):
    monkeypatch.setattr(settings, "demo_public_mode", True)
    monkeypatch.setattr(settings, "cognito_user_pool_id", "")
    assert _client().get("/api/private").status_code == 200
