"""Cognito OAuth callback — exchanges auth code for tokens, sets cookie, redirects home.

Endpoints:
- GET /api/auth/login    : redirect to Cognito Hosted UI with a fresh `state`
- GET /api/auth/callback : verify `state`, exchange ?code=... for tokens, set cookie, 302 to /
- GET /api/auth/logout   : clear cookie, 302 to Cognito logout
- GET /api/auth/whoami   : return auth status (exempt from middleware, reads cookie)

The hosted-UI domain and the app client come from the environment and have no
default. Without them the three redirecting endpoints answer 503 instead of
sending the browser to a login page that does not exist, and `whoami` says
`login: false` so the sidebar does not offer a login button.
"""
from __future__ import annotations
import os
import secrets
import httpx
from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse

from api.config import settings

router = APIRouter(prefix="/auth", tags=["auth"])

COGNITO_DOMAIN = os.environ.get("COGNITO_DOMAIN", "")
CLIENT_ID = settings.cognito_client_id
APP_BASE = os.environ.get("APP_BASE_URL", "https://gcc.whchoi.net")
CALLBACK_URL = f"{APP_BASE}/api/auth/callback"
LOGOUT_URL = f"{APP_BASE}/api/auth/logout"
COOKIE_NAME = "gcc_id_token"
# OAuth `state` bound to the browser that started the login (login-CSRF protection).
STATE_COOKIE = "gcc_oauth_state"
_STATE_TTL_S = 600


def _login_configured() -> bool:
    return bool(COGNITO_DOMAIN and CLIENT_ID and settings.cognito_user_pool_id)


def _not_configured() -> JSONResponse:
    return JSONResponse({"error": "login is not configured"}, status_code=503)


@router.get("/login", response_model=None)
async def login():
    """Login entrypoint — redirects to Cognito Hosted UI with a fresh `state`."""
    if not _login_configured():
        return _not_configured()
    state = secrets.token_urlsafe(32)
    url = (
        f"https://{COGNITO_DOMAIN}/login?client_id={CLIENT_ID}"
        f"&response_type=code&scope=openid+email"
        f"&redirect_uri={CALLBACK_URL}&state={state}"
    )
    response = RedirectResponse(url=url)
    # SameSite=Lax still sends it on Cognito's top-level redirect back to /callback.
    response.set_cookie(
        key=STATE_COOKIE,
        value=state,
        max_age=_STATE_TTL_S,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/api/auth",
    )
    return response


@router.get("/callback", response_model=None)
async def callback(request: Request, code: str = Query(...), state: str = Query("")):
    """Verify `state`, exchange auth code for id_token, set cookie, redirect to home."""
    if not _login_configured():
        return _not_configured()
    expected = request.cookies.get(STATE_COOKIE, "")
    if not expected or not secrets.compare_digest(state, expected):
        # A 400, not a redirect to /login: bouncing back would loop forever for a
        # browser that drops the state cookie.
        return JSONResponse({"error": "invalid_oauth_state"}, status_code=400)
    token_url = f"https://{COGNITO_DOMAIN}/oauth2/token"
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.post(
            token_url,
            data={
                "grant_type": "authorization_code",
                "client_id": CLIENT_ID,
                "code": code,
                "redirect_uri": CALLBACK_URL,
            },
            headers={"content-type": "application/x-www-form-urlencoded"},
        )
    if resp.status_code != 200:
        return RedirectResponse(url=f"{APP_BASE}/api/auth/login?error=token_exchange")
    payload = resp.json()
    id_token = payload.get("id_token")
    if not id_token:
        return RedirectResponse(url=f"{APP_BASE}/api/auth/login?error=no_id_token")
    # Redirect to / (dashboard) and set cookie. SameSite=Lax allows the cookie on top-level navigations.
    response = RedirectResponse(url=f"{APP_BASE}/")
    response.set_cookie(
        key=COOKIE_NAME,
        value=id_token,
        max_age=3600,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )
    response.delete_cookie(STATE_COOKIE, path="/api/auth")
    return response


@router.get("/logout", response_model=None)
async def logout():
    """Clear cookie and redirect to Cognito logout.

    Cognito requires `logout_uri` to exact-string-match one of the App
    Client's registered LogoutURLs — trailing slash and all. The pool has
    `https://gcc-ontology.whchoi.net/` registered (with slash), so we strip
    any trailing slash from APP_BASE and re-add exactly one to avoid drift
    if APP_BASE_URL ever changes shape.
    """
    if not _login_configured():
        return _not_configured()
    logout_redirect = APP_BASE.rstrip("/") + "/"
    cognito_logout = (
        f"https://{COGNITO_DOMAIN}/logout?client_id={CLIENT_ID}"
        f"&logout_uri={logout_redirect}"
    )
    response = RedirectResponse(url=cognito_logout)
    response.delete_cookie(COOKIE_NAME, path="/")
    return response


@router.get("/whoami")
async def whoami(request: Request) -> JSONResponse:
    """Return auth status by inspecting the gcc_id_token cookie.

    This endpoint is exempt from the auth middleware (path startswith /api/auth).
    Returns { authenticated: true, email, sub } or { authenticated: false,
    mode, login }: `mode` is how the API treats requests (`demo_public` or
    `cognito`) and `login` whether there is a login page to send the user to.
    """
    signed_out = {
        "authenticated": False,
        "mode": "demo_public" if settings.demo_public_mode else "cognito",
        "login": _login_configured(),
    }
    token = request.cookies.get(COOKIE_NAME)
    if not token or not _login_configured():
        return JSONResponse(signed_out)
    try:
        import requests as _requests
        from jose import jwt

        # Light-weight JWKS fetch (no caching needed — response is small and fast)
        jwks_url = (
            f"https://cognito-idp.{settings.cognito_region}.amazonaws.com"
            f"/{settings.cognito_user_pool_id}/.well-known/jwks.json"
        )
        keys = _requests.get(jwks_url, timeout=5).json().get("keys", [])
        header = jwt.get_unverified_header(token)
        key = next((k for k in keys if k["kid"] == header.get("kid")), None)
        if not key:
            return JSONResponse({**signed_out, "reason": "unknown_kid"})
        # audience 검증 활성 — 같은 user pool 의 *다른* app client 가 발급한
        # 토큰을 받아들이지 않도록 CLIENT_ID 매칭 강제 (high-severity 보안 fix).
        # verify_at_hash 만 비활성: ID token 에 at_hash 가 항상 있는 건 아님
        # (authorization code flow vs implicit flow 차이).
        claims = jwt.decode(
            token, key, algorithms=["RS256"],
            audience=CLIENT_ID,
            options={"verify_at_hash": False},
        )
        return JSONResponse({
            "authenticated": True,
            "email": claims.get("email"),
            "sub": claims.get("sub"),
            "username": claims.get("cognito:username"),
        })
    except Exception:
        return JSONResponse(signed_out)
