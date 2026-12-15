from unittest.mock import patch, MagicMock, AsyncMock
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from api.config import settings
from api.main import app
from api.routers import auth


@pytest.fixture
def login_configured(monkeypatch):
    """A hosted-UI domain, an app client and a user pool, as a deployment with
    login wired would have in its environment."""
    monkeypatch.setattr(auth, "COGNITO_DOMAIN", "gcc-test.auth.us-east-1.amazoncognito.com")
    monkeypatch.setattr(auth, "CLIENT_ID", "test-client")
    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_TEST")


@pytest.mark.parametrize("path", ["/api/auth/login", "/api/auth/callback?code=x", "/api/auth/logout"])
def test_without_login_configuration_the_redirects_answer_503(monkeypatch, path):
    # No default domain or client: the browser is not sent to another project's login page.
    monkeypatch.setattr(auth, "COGNITO_DOMAIN", "")
    monkeypatch.setattr(auth, "CLIENT_ID", "")
    r = TestClient(app).get(path, follow_redirects=False)
    assert r.status_code == 503
    assert r.json() == {"error": "login is not configured"}


def test_whoami_says_whether_there_is_a_login_page(monkeypatch):
    monkeypatch.setattr(auth, "COGNITO_DOMAIN", "")
    monkeypatch.setattr(settings, "demo_public_mode", True)
    body = TestClient(app).get("/api/auth/whoami").json()
    assert body == {"authenticated": False, "mode": "demo_public", "login": False}


def test_whoami_with_login_configured_and_no_cookie(login_configured, monkeypatch):
    monkeypatch.setattr(settings, "demo_public_mode", False)
    body = TestClient(app).get("/api/auth/whoami").json()
    assert body == {"authenticated": False, "mode": "cognito", "login": True}


def test_login_redirects_to_cognito(login_configured):
    client = TestClient(app)
    r = client.get("/api/auth/login", follow_redirects=False)
    assert r.status_code == 307 or r.status_code == 302
    assert "gcc-test.auth.us-east-1.amazoncognito.com" in r.headers["location"]
    assert "client_id=test-client" in r.headers["location"]


def test_login_binds_a_state_to_the_browser(login_configured):
    client = TestClient(app)
    r = client.get("/api/auth/login", follow_redirects=False)
    state = parse_qs(urlparse(r.headers["location"]).query)["state"][0]
    assert len(state) >= 32
    cookie = r.headers["set-cookie"]
    assert f"gcc_oauth_state={state}" in cookie
    assert "HttpOnly" in cookie and "Secure" in cookie and "Path=/api/auth" in cookie
    # A second login gets a different state.
    other = client.get("/api/auth/login", follow_redirects=False)
    assert parse_qs(urlparse(other.headers["location"]).query)["state"][0] != state


@pytest.mark.parametrize("query, cookie", [
    ("code=AUTH_CODE", None),                          # no state at all
    ("code=AUTH_CODE&state=abc", None),                # state without the cookie
    ("code=AUTH_CODE", "abc"),                         # the cookie without state
    ("code=AUTH_CODE&state=abc", "another-browser"),   # a state issued to someone else
])
@patch("api.routers.auth.httpx.AsyncClient")
def test_callback_refuses_a_state_it_did_not_issue(mock_client_cls, login_configured, query, cookie):
    client = TestClient(app, base_url="https://testserver")
    if cookie:
        client.cookies.set("gcc_oauth_state", cookie, path="/api/auth")
    r = client.get(f"/api/auth/callback?{query}", follow_redirects=False)
    assert r.status_code == 400
    assert r.json() == {"error": "invalid_oauth_state"}
    assert "gcc_id_token" not in r.headers.get("set-cookie", "")
    mock_client_cls.assert_not_called()   # the code is never sent to Cognito


@patch("api.routers.auth.httpx.AsyncClient")
def test_callback_exchanges_code_and_sets_cookie(mock_client_cls, login_configured):
    # Build a fake async context manager whose .post() returns a mock response
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json = lambda: {"id_token": "fake-jwt"}

    mock_inner = AsyncMock()
    mock_inner.post = AsyncMock(return_value=mock_response)

    mock_ctx = MagicMock()
    mock_ctx.__aenter__ = AsyncMock(return_value=mock_inner)
    mock_ctx.__aexit__ = AsyncMock(return_value=False)

    mock_client_cls.return_value = mock_ctx

    client = TestClient(app, base_url="https://testserver")
    client.cookies.set("gcc_oauth_state", "issued-state", path="/api/auth")
    r = client.get("/api/auth/callback?code=AUTH_CODE&state=issued-state", follow_redirects=False)
    assert r.status_code in (302, 307)
    cookies = r.headers.get("set-cookie", "")
    assert "gcc_id_token=fake-jwt" in cookies
    # The state is single use: the callback clears it.
    assert "gcc_oauth_state=" in cookies and "Max-Age=0" in cookies
    mock_inner.post.assert_awaited_once()


def test_logout_clears_cookie(login_configured):
    client = TestClient(app)
    r = client.get("/api/auth/logout", follow_redirects=False)
    assert r.status_code in (302, 307)
    assert "amazoncognito.com" in r.headers["location"]
    cookies = r.headers.get("set-cookie", "")
    assert "gcc_id_token" in cookies and "Max-Age=0" in cookies
