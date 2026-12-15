"""FastAPI entry — registers the routers, the auth middleware and CORS."""
from __future__ import annotations
import importlib
import logging
from typing import List, Tuple

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.config import settings
from api.middleware_auth import CognitoBearerAuth

logging.basicConfig(level=settings.log_level)
log = logging.getLogger("gcc.api")

app = FastAPI(title="ontology-gcc api", version="0.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://gcc.whchoi.net",
        "https://gcc-ontology.whchoi.net",  # legacy alias (deprecated)
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(CognitoBearerAuth, exempt_paths=["/healthz", "/docs", "/openapi.json"])

# (module under api/routers, prefix). A router without a prefix here carries
# its own (`/api/<scenario>`).
ROUTERS: List[Tuple[str, str]] = [
    ("auth", "/api"),
    ("ops", "/api"),
    ("ops_resources", ""),
    ("objects", ""),
    ("personas", ""),
    ("ontology", ""),
    # Scenarios A–N.
    ("search", ""),
    ("chat", ""),
    ("insights", ""),
    ("persona_match", ""),
    ("cluster", ""),
    ("lookalike", ""),
    ("campaign_roi", ""),
    ("network_map", ""),
    ("compliance", ""),
    ("external_signal", ""),
    ("outlier", ""),
    ("payment", ""),
    ("journey", ""),
    ("weather", ""),
]

# Routers that failed to import. The app still starts — the others can be
# looked at — but /healthz answers 503, so the load balancer does not put a
# task with missing routes into service and a rollout of a broken image stops
# at the old tasks.
failed_routers: List[str] = []


def _register() -> None:
    for name, prefix in ROUTERS:
        try:
            module = importlib.import_module(f"api.routers.{name}")
            app.include_router(module.router, prefix=prefix)
        except Exception:
            log.exception("router %s not registered", name)
            failed_routers.append(name)


_register()


@app.get("/healthz")
def healthz() -> JSONResponse:
    if failed_routers:
        return JSONResponse(
            {"status": "degraded", "failed_routers": sorted(failed_routers)},
            status_code=503,
        )
    return JSONResponse({"status": "ok"})
