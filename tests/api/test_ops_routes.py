"""The ops console routes: /api/ops/resources, /api/ops/stores and /healthz."""
from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from api import main
from api.services import infra_status, store_contents

client = TestClient(main.app)


def _status() -> infra_status.InfraStatus:
    return infra_status.InfraStatus(
        checked_at="2026-12-15T00:00:00+00:00",
        cache_ttl_s=infra_status.CACHE_TTL_S,
        compute=infra_status.ComputeStatus(cluster="ontology-gcc-dev-cluster", error="access_denied"),
        graph=infra_status.GraphStatus(identifier="ontology-gcc-dev-neptune", status="available"),
        search=infra_status.SearchStatus(collection="ontology-gcc-dev", doc_count=50561),
        edge=infra_status.EdgeStatus(error="not_found"),
        auth=infra_status.AuthStatus(mode="demo_public", error="not_configured"),
        storage=infra_status.StorageStatus(error="not_configured"),
        ai=infra_status._ai(),
    )


def test_resources_returns_every_group_with_its_reason():
    with patch("api.routers.ops_resources.infra_status.collect", return_value=_status()):
        r = client.get("/api/ops/resources")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"checked_at", "cache_ttl_s", "compute", "graph", "search",
                         "edge", "auth", "storage", "ai"}
    assert body["compute"] == {"cluster": "ontology-gcc-dev-cluster", "services": [], "error": "access_denied"}
    assert body["graph"]["status"] == "available" and body["graph"]["error"] is None
    assert body["auth"]["mode"] == "demo_public"
    assert body["ai"]["compute"] == "local"


def test_stores_returns_the_graph_and_the_index():
    contents = store_contents.StoreContents(
        checked_at="2026-12-15T00:00:00+00:00", cache_ttl_s=store_contents.CACHE_TTL_S,
        graph=store_contents.GraphContents(error="not_configured"),
        search=store_contents.SearchContents(index="ontology-gcc-dev-kb-index", documents=50561),
    )
    with patch("api.routers.ops_resources.store_contents.collect", return_value=contents):
        r = client.get("/api/ops/stores")
    assert r.status_code == 200
    body = r.json()
    assert body["graph"]["error"] == "not_configured" and body["graph"]["nodes"] is None
    assert body["search"]["documents"] == 50561


@pytest.mark.parametrize("area", ["ingest", "guardrail", "memory", "eval", "trace"])
def test_the_sample_data_endpoints_are_gone(area):
    # /api/ops/{area} returned made-up figures; the pages read /api/ops/live/*.
    assert client.get(f"/api/ops/{area}").status_code == 404
    assert client.get(f"/api/ops/live/{area}").status_code == 200


def test_every_router_registered():
    assert main.failed_routers == []
    paths = {route.path for route in main.app.routes}
    assert {"/api/ops/resources", "/api/ops/stores", "/api/ops/live/ingest", "/healthz"} <= paths


def test_healthz_is_503_when_a_router_failed_to_import(monkeypatch):
    monkeypatch.setattr(main, "failed_routers", ["weather", "chat"])
    r = client.get("/healthz")
    assert r.status_code == 503
    assert r.json() == {"status": "degraded", "failed_routers": ["chat", "weather"]}


def test_a_router_that_does_not_import_is_recorded_and_the_rest_register(monkeypatch):
    monkeypatch.setattr(main, "failed_routers", [])
    monkeypatch.setattr(main, "ROUTERS", [("no_such_router", ""), ("personas", "")])
    monkeypatch.setattr(main, "app", main.FastAPI())
    main._register()
    assert main.failed_routers == ["no_such_router"]
    assert "/api/personas" in {route.path for route in main.app.routes}
