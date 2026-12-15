"""Cognito JWT bearer middleware. Verifies JWT signature against the user pool's
JWKS public keys. Group claim (`cognito:groups`) is exposed via request.state.user_groups
so downstream router-level guards can authorize per persona.

Three states, in this order: demo public mode lets every request through as the
demo user; without a user pool and an app client in the environment there is
nothing to verify a token against, and the answer is 503 (a deployment fault,
not the caller's); otherwise the ID token is verified and a bad one is 401.
"""
from __future__ import annotations
import logging
import time
from typing import Iterable
import requests
from jose import jwt, JWTError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from api.config import settings

log = logging.getLogger("gcc.auth")


class CognitoBearerAuth(BaseHTTPMiddleware):
    def __init__(self, app, exempt_paths: Iterable[str] = ()):
        super().__init__(app)
        self.exempt = set(exempt_paths) | {"/healthz", "/docs", "/openapi.json", "/api/auth"}
        self._jwks_cache: dict | None = None
        self._jwks_fetched_at: float = 0.0

    async def dispatch(self, request: Request, call_next):
        if any(request.url.path.startswith(p) for p in self.exempt):
            return await call_next(request)
        if settings.demo_public_mode:
            # Demo mode: allow anonymous, mark identity as demo user.
            request.state.user_email = "demo@public-mode"
            request.state.user_groups = ["demo"]
            return await call_next(request)
        if not (settings.cognito_user_pool_id and settings.cognito_client_id):
            # No default pool: a token verified against some other pool of the
            # account would be accepted as this one's.
            log.error("auth: COGNITO_USER_POOL_ID / COGNITO_CLIENT_ID unset and not in demo mode")
            return JSONResponse({"error": "authentication is not configured"}, status_code=503)
        # Accept either Authorization: Bearer <token> OR gcc_id_token cookie
        auth = request.headers.get("authorization", "")
        token: str | None = None
        if auth.lower().startswith("bearer "):
            token = auth[7:].strip()
        if not token:
            token = request.cookies.get("gcc_id_token")
        if not token:
            log.warning("auth: no token for %s %s (cookies: %s)", request.method, request.url.path, list(request.cookies.keys()))
            return JSONResponse({"error": "authentication required"}, status_code=401)
        try:
            claims = self._verify(token)
        except JWTError as e:
            log.warning("auth: jwt error for %s %s — %s", request.method, request.url.path, e)
            # The reason stays in the log: it tells a caller which check failed.
            return JSONResponse({"error": "invalid token"}, status_code=401)
        except Exception as e:
            log.error("auth: unexpected error for %s %s — %s: %s", request.method, request.url.path, type(e).__name__, e)
            return JSONResponse({"error": "authentication error"}, status_code=401)
        request.state.user_email = claims.get("email")
        request.state.user_groups = claims.get("cognito:groups", []) or []
        return await call_next(request)

    def _jwks(self) -> dict:
        if self._jwks_cache and time.time() - self._jwks_fetched_at < 3600:
            return self._jwks_cache
        url = (
            f"https://cognito-idp.{settings.cognito_region}.amazonaws.com"
            f"/{settings.cognito_user_pool_id}/.well-known/jwks.json"
        )
        resp = requests.get(url, timeout=5)
        resp.raise_for_status()
        self._jwks_cache = resp.json()
        self._jwks_fetched_at = time.time()
        return self._jwks_cache

    def _verify(self, token: str) -> dict:
        unverified_header = jwt.get_unverified_header(token)
        kid = unverified_header.get("kid")
        keys = self._jwks().get("keys", [])
        key = next((k for k in keys if k["kid"] == kid), None)
        if not key:
            raise JWTError("kid not in JWKS")
        # audience 검증 활성 — 같은 user pool 의 *다른* app client 토큰 거부.
        return jwt.decode(
            token, key, algorithms=["RS256"],
            audience=settings.cognito_client_id,
            options={"verify_at_hash": False},
        )
