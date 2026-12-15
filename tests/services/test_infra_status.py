"""api/services/infra_status.py — what GET /api/ops/resources reports.

Every AWS client is a mock patched at the import site; nothing here reaches AWS.
"""
from __future__ import annotations

import datetime as dt
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock, patch

import pytest
from botocore.exceptions import ClientError, EndpointConnectionError

from api.config import settings
from api.services import infra_status
from api.services.infra_status import Skip, reason_of

ACCOUNT = "123456789012"
ORIGIN_SECRET = "origin-verify-value-that-must-not-leave"


def _client_error(code: str, op: str = "Describe") -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": f"arn:aws:x:{ACCOUNT}:y is not allowed"}}, op)


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    infra_status.reset_cache()
    monkeypatch.setattr(settings, "resource_prefix", "ontology-gcc-dev")
    yield
    infra_status.reset_cache()


# ─── reasons ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("exc, reason", [
    (_client_error("AccessDeniedException"), "access_denied"),
    (_client_error("AccessDenied"), "access_denied"),
    (_client_error("NotAuthorizedException"), "access_denied"),
    (_client_error("UnauthorizedOperation"), "access_denied"),
    (_client_error("ResourceNotFoundException"), "not_found"),
    (_client_error("DBClusterNotFoundFault"), "not_found"),
    (_client_error("NoSuchDistribution"), "not_found"),
    (_client_error("ThrottlingException"), "error"),
    (EndpointConnectionError(endpoint_url="https://ecs.example"), "unreachable"),
    (Skip("not_configured"), "not_configured"),
    (ValueError("boom"), "error"),
])
def test_reason_of(exc, reason):
    assert reason_of(exc) == reason


def test_reason_of_reads_other_libraries_by_class_name():
    # opensearch-py and requests are not imported by the module.
    assert reason_of(type("AuthorizationException", (Exception,), {})()) == "access_denied"
    assert reason_of(type("NotFoundError", (Exception,), {})()) == "not_found"
    assert reason_of(type("ConnectionTimeout", (Exception,), {})()) == "unreachable"
    assert reason_of(type("ReadTimeout", (Exception,), {})()) == "unreachable"
    http_error = type("HTTPError", (Exception,), {})()
    http_error.response = MagicMock(status_code=403)
    assert reason_of(http_error) == "access_denied"


def test_a_failed_read_logs_the_code_and_not_the_message(caplog):
    with caplog.at_level("WARNING", logger="gcc.infra_status"):
        value, reason = infra_status.attempt("ecs services", lambda: (_ for _ in ()).throw(
            _client_error("AccessDeniedException")))
    assert (value, reason) == (None, "access_denied")
    assert "AccessDeniedException" in caplog.text
    assert ACCOUNT not in caplog.text  # the message can carry an ARN


# ─── compute ────────────────────────────────────────────────────────────────


def _service(name: str, running: int = 2) -> dict:
    return {
        "serviceName": name, "status": "ACTIVE", "desiredCount": 2,
        "runningCount": running, "pendingCount": 0,
        "taskDefinition": f"arn:aws:ecs:ap-northeast-2:{ACCOUNT}:task-definition/{name}:3",
        "deployments": [
            {"status": "ACTIVE", "rolloutState": "COMPLETED",
             "taskDefinition": f"arn:aws:ecs:ap-northeast-2:{ACCOUNT}:task-definition/{name}:3"},
            {"status": "PRIMARY", "rolloutState": "IN_PROGRESS",
             "taskDefinition": f"arn:aws:ecs:ap-northeast-2:{ACCOUNT}:task-definition/{name}:4",
             "updatedAt": dt.datetime(2026, 12, 15, 9, 0, tzinfo=dt.timezone.utc)},
        ],
    }


def test_compute_reads_the_two_services_of_the_prefix():
    ecs = MagicMock()
    ecs.describe_services.return_value = {"services": [
        _service("ontology-gcc-dev-web"), _service("ontology-gcc-dev-api", running=1),
    ]}
    with patch("api.services.infra_status.aws_clients.ecs", return_value=ecs):
        status = infra_status._compute()

    ecs.describe_services.assert_called_once_with(
        cluster="ontology-gcc-dev-cluster",
        services=["ontology-gcc-dev-api", "ontology-gcc-dev-web"],
    )
    assert status.error is None
    assert [s.name for s in status.services] == ["ontology-gcc-dev-api", "ontology-gcc-dev-web"]
    api = status.services[0]
    assert (api.desired, api.running, api.rollout_state) == (2, 1, "IN_PROGRESS")
    # The deployment the service is moving to, as family:revision — no ARN.
    assert api.task_definition == "ontology-gcc-dev-api:4"
    assert api.deployed_at == "2026-12-15T09:00:00+00:00"
    assert ACCOUNT not in status.model_dump_json()


def test_compute_denied_has_a_reason_and_no_services():
    ecs = MagicMock()
    ecs.describe_services.side_effect = _client_error("AccessDeniedException")
    with patch("api.services.infra_status.aws_clients.ecs", return_value=ecs):
        status = infra_status._compute()
    assert status.error == "access_denied"
    assert status.services == []
    assert status.cluster == "ontology-gcc-dev-cluster"  # what was asked about is still named


def test_compute_with_no_such_service_is_not_found():
    ecs = MagicMock()
    ecs.describe_services.return_value = {"services": [], "failures": [{"reason": "MISSING"}]}
    with patch("api.services.infra_status.aws_clients.ecs", return_value=ecs):
        assert infra_status._compute().error == "not_found"


# ─── graph ──────────────────────────────────────────────────────────────────


def _rds(cluster=None, instance=None) -> MagicMock:
    rds = MagicMock()
    rds.describe_db_clusters.return_value = {"DBClusters": [cluster or {
        "Engine": "neptune", "EngineVersion": "1.4.7.0", "Status": "available",
        "IAMDatabaseAuthenticationEnabled": True, "StorageEncrypted": False,
        "Endpoint": "ontology-gcc-dev-neptune.cluster-abc.ap-northeast-2.neptune.amazonaws.com",
        "DBClusterMembers": [
            {"DBInstanceIdentifier": "reader-1", "IsClusterWriter": False},
            {"DBInstanceIdentifier": "ontology-gcc-dev-neptune-1", "IsClusterWriter": True},
        ],
    }]}
    rds.describe_db_instances.return_value = {"DBInstances": [instance or {
        "DBInstanceClass": "db.r7g.2xlarge", "DBInstanceStatus": "available",
    }]}
    return rds


def _cloudwatch(values: dict) -> MagicMock:
    cw = MagicMock()
    cw.get_metric_data.side_effect = lambda **kw: {"MetricDataResults": [
        {"Id": q["Id"], "Values": values.get(q["Id"], [])} for q in kw["MetricDataQueries"]
    ]}
    return cw


def test_graph_reads_the_cluster_its_writer_and_two_metrics():
    rds, cw = _rds(), _cloudwatch({"memory": [48 * 1024 ** 3, 1.0], "cpu": [12.345]})
    with patch("api.services.infra_status.aws_clients.rds", return_value=rds), \
         patch("api.services.infra_status.aws_clients.cloudwatch", return_value=cw):
        status = infra_status._graph()

    rds.describe_db_clusters.assert_called_once_with(DBClusterIdentifier="ontology-gcc-dev-neptune")
    rds.describe_db_instances.assert_called_once_with(DBInstanceIdentifier="ontology-gcc-dev-neptune-1")
    assert (status.engine, status.engine_version, status.status) == ("neptune", "1.4.7.0", "available")
    assert (status.iam_auth, status.encrypted) == (True, False)
    assert (status.instance_class, status.instance_status) == ("db.r7g.2xlarge", "available")
    assert (status.free_memory_gb, status.cpu_pct) == (48.0, 12.3)
    assert status.error is status.instance_error is status.metrics_error is None
    assert "neptune.amazonaws.com" not in status.model_dump_json()  # no endpoint


def test_graph_instance_and_metrics_fail_on_their_own():
    rds = _rds()
    rds.describe_db_instances.side_effect = _client_error("AccessDenied")
    cw = MagicMock()
    cw.get_metric_data.side_effect = EndpointConnectionError(endpoint_url="https://monitoring")
    with patch("api.services.infra_status.aws_clients.rds", return_value=rds), \
         patch("api.services.infra_status.aws_clients.cloudwatch", return_value=cw):
        status = infra_status._graph()
    assert status.error is None and status.status == "available"
    assert status.instance_error == "access_denied" and status.instance_class is None
    assert status.metrics_error == "unreachable" and status.free_memory_gb is None


def test_graph_metric_without_a_datapoint_is_none_not_zero():
    with patch("api.services.infra_status.aws_clients.rds", return_value=_rds()), \
         patch("api.services.infra_status.aws_clients.cloudwatch", return_value=_cloudwatch({})):
        status = infra_status._graph()
    assert status.metrics_error is None
    assert status.free_memory_gb is None and status.cpu_pct is None


def test_graph_cluster_denied_asks_nothing_more():
    rds = MagicMock()
    rds.describe_db_clusters.side_effect = _client_error("AccessDeniedException")
    with patch("api.services.infra_status.aws_clients.rds", return_value=rds):
        status = infra_status._graph()
    assert status.error == "access_denied"
    assert status.identifier == "ontology-gcc-dev-neptune"
    rds.describe_db_instances.assert_not_called()


# ─── search ─────────────────────────────────────────────────────────────────


def test_search_collection_and_index_count_are_two_reads(monkeypatch):
    monkeypatch.setattr(settings, "opensearch_host", "abc.ap-northeast-2.aoss.amazonaws.com")
    monkeypatch.setattr(settings, "opensearch_index", "ontology-gcc-dev-kb-index")
    aoss = MagicMock()
    aoss.batch_get_collection.side_effect = _client_error("AccessDeniedException")
    index = MagicMock()
    index.count.return_value = {"count": 50561}
    with patch("api.services.infra_status.aws_clients.opensearch_serverless", return_value=aoss), \
         patch("api.services.opensearch.client", return_value=index):
        status = infra_status._search()

    aoss.batch_get_collection.assert_called_once_with(names=["ontology-gcc-dev"])
    index.count.assert_called_once_with(index="ontology-gcc-dev-kb-index", request_timeout=4)
    assert status.error == "access_denied" and status.status is None
    assert status.doc_count == 50561 and status.doc_count_error is None


def test_search_without_an_endpoint_does_not_ask_the_index(monkeypatch):
    monkeypatch.setattr(settings, "opensearch_host", "")
    aoss = MagicMock()
    aoss.batch_get_collection.return_value = {"collectionDetails": [
        {"status": "ACTIVE", "type": "VECTORSEARCH", "standbyReplicas": "ENABLED",
         "arn": f"arn:aws:aoss:ap-northeast-2:{ACCOUNT}:collection/abc"},
    ]}
    with patch("api.services.infra_status.aws_clients.opensearch_serverless", return_value=aoss), \
         patch("api.services.opensearch.client") as index:
        status = infra_status._search()
    index.assert_not_called()
    assert (status.status, status.type, status.standby_replicas) == ("ACTIVE", "VECTORSEARCH", "ENABLED")
    assert status.doc_count is None and status.doc_count_error == "not_configured"
    assert ACCOUNT not in status.model_dump_json()


# ─── edge ───────────────────────────────────────────────────────────────────


def _distribution() -> dict:
    return {"Distribution": {
        "Id": "E123", "ARN": f"arn:aws:cloudfront::{ACCOUNT}:distribution/E123", "Status": "Deployed",
        "DomainName": "d111.cloudfront.net",
        "DistributionConfig": {
            "Enabled": True, "PriceClass": "PriceClass_200", "HttpVersion": "http2",
            "Aliases": {"Quantity": 1, "Items": ["gcc.whchoi.net"]},
            "Origins": {"Items": [{"DomainName": "internal-alb.example", "CustomHeaders": {"Items": [
                {"HeaderName": "X-Origin-Verify", "HeaderValue": ORIGIN_SECRET}]}}]},
        },
    }}


def test_edge_reads_its_own_distribution_field_by_field(monkeypatch):
    monkeypatch.setattr(settings, "cloudfront_distribution_id", "E123")
    cf = MagicMock()
    cf.get_distribution.return_value = _distribution()
    with patch("api.services.infra_status.aws_clients.cloudfront", return_value=cf), \
         patch("api.services.infra_status.aws_clients.ssm_edge") as ssm:
        status = infra_status._edge()

    cf.get_distribution.assert_called_once_with(Id="E123")
    cf.list_distributions.assert_not_called()  # it returns every project's origin headers
    ssm.assert_not_called()
    assert (status.status, status.enabled, status.price_class, status.http_version) == (
        "Deployed", True, "PriceClass_200", "http2")
    assert status.aliases == ["gcc.whchoi.net"]
    dumped = status.model_dump_json()
    for secret in (ORIGIN_SECRET, "internal-alb.example", ACCOUNT, "E123", "d111.cloudfront.net"):
        assert secret not in dumped


def test_edge_takes_the_id_from_the_parameter_when_the_environment_has_none(monkeypatch):
    monkeypatch.setattr(settings, "cloudfront_distribution_id", "")
    ssm, cf = MagicMock(), MagicMock()
    ssm.get_parameter.return_value = {"Parameter": {"Value": "E999"}}
    cf.get_distribution.return_value = _distribution()
    with patch("api.services.infra_status.aws_clients.cloudfront", return_value=cf), \
         patch("api.services.infra_status.aws_clients.ssm_edge", return_value=ssm):
        infra_status._edge()
        infra_status._edge()
    ssm.get_parameter.assert_called_once_with(Name="/ontology-gcc-dev/edge/distribution-id")
    assert cf.get_distribution.call_args.kwargs == {"Id": "E999"}


def test_edge_without_the_parameter_is_not_found_and_asked_again_next_time(monkeypatch):
    monkeypatch.setattr(settings, "cloudfront_distribution_id", "")
    ssm = MagicMock()
    ssm.get_parameter.side_effect = _client_error("ParameterNotFound")
    with patch("api.services.infra_status.aws_clients.cloudfront") as cf, \
         patch("api.services.infra_status.aws_clients.ssm_edge", return_value=ssm):
        assert infra_status._edge().error == "not_found"
        assert infra_status._edge().error == "not_found"
    assert ssm.get_parameter.call_count == 2  # a failure is not kept
    cf.return_value.get_distribution.assert_not_called()


# ─── auth ───────────────────────────────────────────────────────────────────


def test_auth_in_demo_mode_without_a_pool(monkeypatch):
    monkeypatch.setattr(settings, "demo_public_mode", True)
    monkeypatch.setattr(settings, "cognito_user_pool_id", "")
    with patch("api.services.infra_status.aws_clients.cognito_idp") as idp:
        status = infra_status._auth()
    idp.assert_not_called()
    assert status.mode == "demo_public" and status.error == "not_configured"


def test_auth_reads_the_configured_pool(monkeypatch):
    monkeypatch.setattr(settings, "demo_public_mode", False)
    monkeypatch.setattr(settings, "cognito_user_pool_id", "us-east-1_TEST")
    idp = MagicMock()
    idp.describe_user_pool.return_value = {"UserPool": {
        "Id": "us-east-1_TEST", "Name": "ontology-gcc-dev-userpool",
        "EstimatedNumberOfUsers": 2, "MfaConfiguration": "OFF",
        "Arn": f"arn:aws:cognito-idp:us-east-1:{ACCOUNT}:userpool/us-east-1_TEST",
    }}
    with patch("api.services.infra_status.aws_clients.cognito_idp", return_value=idp):
        status = infra_status._auth()
    assert (status.mode, status.pool_name, status.estimated_users, status.mfa) == (
        "cognito", "ontology-gcc-dev-userpool", 2, "OFF")
    dumped = status.model_dump_json()
    assert "us-east-1_TEST" not in dumped and ACCOUNT not in dumped


# ─── storage ────────────────────────────────────────────────────────────────


def test_storage_names_buckets_by_role_only(monkeypatch):
    monkeypatch.setenv("RAW_DOCS_BUCKET", f"ontology-gcc-dev-raw-docs-{ACCOUNT}")
    monkeypatch.setenv("UPLOADS_BUCKET", f"ontology-gcc-dev-uploads-{ACCOUNT}")
    monkeypatch.delenv("SYNTHETIC_DATA_BUCKET", raising=False)
    cw = _cloudwatch({"size0": [3 * 1024 ** 3], "objects0": [1200.0], "size1": []})
    with patch("api.services.infra_status.aws_clients.cloudwatch", return_value=cw):
        status = infra_status._storage()

    asked = {q["MetricStat"]["Metric"]["Dimensions"][0]["Value"]
             for q in cw.get_metric_data.call_args.kwargs["MetricDataQueries"]}
    assert asked == {f"ontology-gcc-dev-raw-docs-{ACCOUNT}", f"ontology-gcc-dev-uploads-{ACCOUNT}"}
    assert [(b.role, b.size_gb, b.objects) for b in status.buckets] == [
        ("raw-docs", 3.0, 1200), ("uploads", None, None), ("synthetic-data", None, None),
    ]
    assert ACCOUNT not in status.model_dump_json()


def test_storage_without_bucket_names_is_not_configured(monkeypatch):
    for env in ("RAW_DOCS_BUCKET", "UPLOADS_BUCKET", "SYNTHETIC_DATA_BUCKET"):
        monkeypatch.delenv(env, raising=False)
    with patch("api.services.infra_status.aws_clients.cloudwatch") as cw:
        status = infra_status._storage()
    cw.assert_not_called()
    assert status.error == "not_configured"
    assert [b.role for b in status.buckets] == ["raw-docs", "uploads", "synthetic-data"]


# ─── ai ─────────────────────────────────────────────────────────────────────


def test_ai_is_the_configuration_and_placeholders_are_not_resources(monkeypatch):
    monkeypatch.setenv("AGENTCORE_MEMORY_ID", "pending-agentcore-memory-id")
    monkeypatch.setattr(settings, "bedrock_kb_id", "PLACEHOLDER-KB-ID")
    monkeypatch.setattr(settings, "bedrock_guardrail_id", "abc123guardrail")
    ai = infra_status._ai()
    assert ai.memory is False and ai.knowledge_base is False
    assert ai.guardrail is True and ai.compute == "local"
    assert ai.chat_model == settings.BEDROCK_CHAT_MODEL_ID
    assert "abc123guardrail" not in ai.model_dump_json()  # that there is one, not which


# ─── the page ───────────────────────────────────────────────────────────────


def _groups():
    return {
        "compute": infra_status.ComputeStatus(cluster="c"),
        "graph": infra_status.GraphStatus(identifier="g"),
        "search": infra_status.SearchStatus(),
        "edge": infra_status.EdgeStatus(),
        "auth": infra_status.AuthStatus(mode="demo_public"),
        "storage": infra_status.StorageStatus(),
    }


def test_collect_keeps_the_result_for_the_ttl():
    calls = []

    def collect_once():
        calls.append(1)
        return infra_status.InfraStatus(
            checked_at="2026-12-15T00:00:00+00:00", cache_ttl_s=infra_status.CACHE_TTL_S,
            ai=infra_status._ai(), **_groups())

    with patch("api.services.infra_status._collect", side_effect=collect_once):
        first = infra_status.collect()
        assert infra_status.collect() is first
        infra_status.reset_cache()
        infra_status.collect()
    assert len(calls) == 2


def test_gather_gives_each_group_its_own_answer():
    release = threading.Event()

    def slow():
        release.wait(5)
        return infra_status.GraphStatus(status="available")

    def broken():
        raise RuntimeError("bug in one read")

    probes = {
        "compute": (lambda: infra_status.ComputeStatus(cluster="c"), lambda r: infra_status.ComputeStatus(error=r)),
        "graph": (slow, lambda r: infra_status.GraphStatus(error=r)),
        "search": (broken, lambda r: infra_status.SearchStatus(error=r)),
    }
    pool = ThreadPoolExecutor(max_workers=3)
    try:
        started = time.monotonic()
        groups = infra_status.gather(pool, probes, 0.3, "test")
        elapsed = time.monotonic() - started
    finally:
        release.set()
        pool.shutdown(wait=True)

    assert elapsed < 2  # the deadline, not the slow read
    assert groups["compute"].error is None and groups["compute"].cluster == "c"
    assert groups["graph"].error == "unreachable"  # late is not "down": no status is claimed
    assert groups["graph"].status is None
    assert groups["search"].error == "error"
