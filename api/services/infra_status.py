"""Infrastructure status — what GET /api/ops/resources reports.

One read per AWS resource the demo runs on: the two ECS services, the Neptune
cluster and its instance, the OpenSearch Serverless collection, the CloudFront
distribution, the Cognito user pool and the three S3 buckets. The AI group is
the API's own configuration, not a read.

Each group answers on its own. A read that failed says why in ``error`` and
leaves its fields empty — a status this page did not get is never shown as one
it did. The reads run in parallel under one deadline, and the result is kept
for ``CACHE_TTL_S`` per task, so a refresh button is not a stream of AWS calls.

Only names and states leave this module: no ARN, no endpoint, no account id (a
bucket is named by its role), no pool or guardrail id, and nothing from the
distribution's origin configuration (it holds the X-Origin-Verify value).

@see ADR-0025
"""
from __future__ import annotations

import concurrent.futures
import datetime as _dt
import functools
import logging
import os
import threading
import time
from typing import Any, Callable, Dict, List, Literal, Optional, Tuple, TypeVar

from botocore.exceptions import ClientError, HTTPClientError
from botocore.exceptions import ConnectionError as BotoConnectionError
from pydantic import BaseModel

from api import aws_clients
from api.config import settings

log = logging.getLogger("gcc.infra_status")

CACHE_TTL_S = 30
# All reads together. Each call is bounded on its own (aws_clients._STATUS_CONFIG);
# this keeps the answer inside CloudFront's 30 s origin timeout when several are
# slow at once.
_DEADLINE_S = 12

# Why a read has no answer. `not_configured`: the API was not told where the
# resource is (no endpoint / id in its environment), so nothing was asked.
ProbeError = Literal["access_denied", "not_configured", "not_found", "unreachable", "error"]

T = TypeVar("T")
M = TypeVar("M", bound=BaseModel)


class EcsService(BaseModel):
    name: str
    status: Optional[str] = None
    desired: Optional[int] = None
    running: Optional[int] = None
    pending: Optional[int] = None
    # Of the deployment the service is moving to (the only one once a rollout is complete).
    rollout_state: Optional[str] = None
    task_definition: Optional[str] = None  # family:revision
    deployed_at: Optional[str] = None  # ISO 8601, UTC


class ComputeStatus(BaseModel):
    cluster: Optional[str] = None
    services: List[EcsService] = []
    error: Optional[ProbeError] = None


class GraphStatus(BaseModel):
    """The Neptune cluster and its writer instance (provisioned, not serverless)."""

    identifier: Optional[str] = None
    engine: Optional[str] = None
    engine_version: Optional[str] = None
    status: Optional[str] = None
    iam_auth: Optional[bool] = None
    encrypted: Optional[bool] = None
    # Two more reads, each with its own reason: the cluster can answer while the
    # instance or the metric cannot.
    instance_class: Optional[str] = None
    instance_status: Optional[str] = None
    instance_error: Optional[ProbeError] = None
    # Latest five-minute averages from CloudWatch.
    free_memory_gb: Optional[float] = None
    cpu_pct: Optional[float] = None
    metrics_error: Optional[ProbeError] = None
    error: Optional[ProbeError] = None


class SearchStatus(BaseModel):
    collection: Optional[str] = None
    status: Optional[str] = None
    type: Optional[str] = None
    standby_replicas: Optional[str] = None
    index: Optional[str] = None
    # Read through the collection's data plane, not its control plane: its own reason.
    doc_count: Optional[int] = None
    doc_count_error: Optional[ProbeError] = None
    error: Optional[ProbeError] = None


class EdgeStatus(BaseModel):
    status: Optional[str] = None
    enabled: Optional[bool] = None
    aliases: List[str] = []
    price_class: Optional[str] = None
    http_version: Optional[str] = None
    error: Optional[ProbeError] = None


class AuthStatus(BaseModel):
    # How the API treats a request: `demo_public` skips token verification
    # (DEMO_PUBLIC_MODE), `cognito` verifies the ID token. A setting, not a read.
    mode: Literal["demo_public", "cognito"]
    pool_name: Optional[str] = None
    estimated_users: Optional[int] = None
    mfa: Optional[str] = None
    error: Optional[ProbeError] = None


class Bucket(BaseModel):
    role: str  # what the bucket is for; its name carries the account id and stays here
    size_gb: Optional[float] = None
    objects: Optional[int] = None


class StorageStatus(BaseModel):
    buckets: List[Bucket] = []
    error: Optional[ProbeError] = None


class AiStatus(BaseModel):
    """What the API is configured to call. Nothing here was asked of Bedrock."""

    chat_model: str
    chat_effort: str
    embed_model: str
    rerank: bool  # a reranker is configured; without one, search keeps the RRF order
    guardrail: bool
    guardrail_version: Optional[str] = None
    knowledge_base: bool
    memory: bool  # an AgentCore Memory id is configured
    # Where charts and clustering are computed: the AgentCore sandbox, or this container.
    compute: Literal["sandbox", "local"]


class InfraStatus(BaseModel):
    checked_at: str  # ISO 8601, UTC — when the reads ran, not when this copy was served
    cache_ttl_s: int
    compute: ComputeStatus
    graph: GraphStatus
    search: SearchStatus
    edge: EdgeStatus
    auth: AuthStatus
    storage: StorageStatus
    ai: AiStatus


class Skip(Exception):
    """A read that knows why it has no answer."""

    def __init__(self, reason: ProbeError):
        super().__init__(reason)
        self.reason = reason


_DENIED = ("AccessDenied", "Unauthorized", "NotAuthorized", "AuthorizationError", "Forbidden")
_UNREACHABLE_NAMES = ("ConnectionError", "ConnectionTimeout", "ConnectTimeout", "ReadTimeout", "Timeout")


def reason_of(exc: BaseException) -> ProbeError:
    """Why a read failed, as one of the five reasons the page can show."""
    if isinstance(exc, Skip):
        return exc.reason
    if isinstance(exc, ClientError):
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if any(word in code for word in _DENIED):
            return "access_denied"
        if "NotFound" in code or code.startswith("NoSuch"):
            return "not_found"
        return "error"
    if isinstance(exc, (BotoConnectionError, HTTPClientError)):
        return "unreachable"
    # opensearch-py and requests (the index count, the graph): by class name, so
    # this module does not import either.
    name = type(exc).__name__
    if name in ("AuthorizationException", "AuthenticationException"):
        return "access_denied"
    if name == "NotFoundError":
        return "not_found"
    if name in _UNREACHABLE_NAMES:
        return "unreachable"
    status = getattr(getattr(exc, "response", None), "status_code", None)
    if status in (401, 403):
        return "access_denied"
    return "error"


def attempt(what: str, read: Callable[[], T]) -> Tuple[Optional[T], Optional[ProbeError]]:
    """The value ``read`` returned, or the reason it returned none."""
    try:
        return read(), None
    except Exception as exc:  # a failed read is a state of the page, not a failed request
        reason = reason_of(exc)
        if reason != "not_configured":
            # The type and the AWS error code, not the message: a message can
            # carry an ARN or an endpoint into the log line.
            code = exc.response.get("Error", {}).get("Code", "") if isinstance(exc, ClientError) else ""
            log.warning("ops read: %s failed (%s): %s %s", what, reason, type(exc).__name__, code)
        return None, reason


def _with(base: M, **fields: Any) -> M:
    return type(base).model_validate({**base.model_dump(), **fields})


def _read(what: str, base: M, read: Callable[[], Dict[str, Any]]) -> M:
    """``base`` with the fields ``read`` returned, or with the reason there are none."""
    fields, reason = attempt(what, read)
    return _with(base, **fields) if fields is not None else _with(base, error=reason)


def _iso(when: Optional[_dt.datetime]) -> Optional[str]:
    if when is None:
        return None
    return when.astimezone(_dt.timezone.utc).isoformat(timespec="seconds")


def _latest(metrics: Dict[str, Tuple[str, str, List[Dict[str, str]], int, str]],
            minutes: int) -> Dict[str, Optional[float]]:
    """The newest value of each metric, or None when CloudWatch holds no datapoint
    in the window. ``metrics``: id → (namespace, name, dimensions, period, stat)."""
    end = _dt.datetime.now(_dt.timezone.utc)
    resp = aws_clients.cloudwatch().get_metric_data(
        MetricDataQueries=[
            {
                "Id": metric_id,
                "MetricStat": {
                    "Metric": {"Namespace": namespace, "MetricName": name, "Dimensions": dimensions},
                    "Period": period,
                    "Stat": stat,
                },
            }
            for metric_id, (namespace, name, dimensions, period, stat) in metrics.items()
        ],
        StartTime=end - _dt.timedelta(minutes=minutes),
        EndTime=end,
        ScanBy="TimestampDescending",
    )
    out: Dict[str, Optional[float]] = {metric_id: None for metric_id in metrics}
    for result in resp.get("MetricDataResults") or []:
        values = result.get("Values") or []
        if result.get("Id") in out and values:
            out[result["Id"]] = float(values[0])
    return out


# ─── compute ────────────────────────────────────────────────────────────────


def _ecs_service(svc: Dict[str, Any]) -> EcsService:
    deployments = svc.get("deployments") or []
    primary = next(
        (d for d in deployments if d.get("status") == "PRIMARY"),
        deployments[0] if deployments else {},
    )
    task_definition = primary.get("taskDefinition") or svc.get("taskDefinition") or ""
    return EcsService(
        name=svc.get("serviceName") or "",
        status=svc.get("status"),
        desired=svc.get("desiredCount"),
        running=svc.get("runningCount"),
        pending=svc.get("pendingCount"),
        rollout_state=primary.get("rolloutState"),
        task_definition=task_definition.rsplit("/", 1)[-1] or None,
        deployed_at=_iso(primary.get("updatedAt")),
    )


def _compute() -> ComputeStatus:
    prefix = settings.resource_prefix
    base = ComputeStatus(cluster=f"{prefix}-cluster")
    names = [f"{prefix}-api", f"{prefix}-web"]

    def read() -> Dict[str, Any]:
        resp = aws_clients.ecs().describe_services(cluster=base.cluster, services=names)
        found = {svc.get("serviceName"): svc for svc in resp.get("services") or []}
        if not found:
            raise Skip("not_found")
        return {"services": [_ecs_service(found[name]) for name in names if name in found]}

    return _read("ecs services", base, read)


# ─── graph ──────────────────────────────────────────────────────────────────


def _graph() -> GraphStatus:
    cluster_id = f"{settings.resource_prefix}-neptune"
    base = GraphStatus(identifier=cluster_id)
    writer: Dict[str, str] = {}

    def read() -> Dict[str, Any]:
        resp = aws_clients.rds().describe_db_clusters(DBClusterIdentifier=cluster_id)
        clusters = resp.get("DBClusters") or []
        if not clusters:
            raise Skip("not_found")
        cluster = clusters[0]
        members = cluster.get("DBClusterMembers") or []
        member = next((m for m in members if m.get("IsClusterWriter")), members[0] if members else {})
        if member.get("DBInstanceIdentifier"):
            writer["id"] = str(member["DBInstanceIdentifier"])
        return {
            "engine": cluster.get("Engine"),
            "engine_version": cluster.get("EngineVersion"),
            "status": cluster.get("Status"),
            "iam_auth": cluster.get("IAMDatabaseAuthenticationEnabled"),
            "encrypted": cluster.get("StorageEncrypted"),
        }

    status = _read(f"{cluster_id} cluster", base, read)
    if status.error or "id" not in writer:
        return status
    instance_id = writer["id"]

    def instance() -> Dict[str, Any]:
        resp = aws_clients.rds().describe_db_instances(DBInstanceIdentifier=instance_id)
        instances = resp.get("DBInstances") or []
        if not instances:
            raise Skip("not_found")
        return {
            "instance_class": instances[0].get("DBInstanceClass"),
            "instance_status": instances[0].get("DBInstanceStatus"),
        }

    def metrics() -> Dict[str, Any]:
        dimensions = [{"Name": "DBInstanceIdentifier", "Value": instance_id}]
        latest = _latest(
            {
                "memory": ("AWS/Neptune", "FreeableMemory", dimensions, 300, "Average"),
                "cpu": ("AWS/Neptune", "CPUUtilization", dimensions, 300, "Average"),
            },
            minutes=20,
        )
        memory, cpu = latest["memory"], latest["cpu"]
        return {
            "free_memory_gb": round(memory / (1024 ** 3), 1) if memory is not None else None,
            "cpu_pct": round(cpu, 1) if cpu is not None else None,
        }

    fields, reason = attempt(f"{instance_id} instance", instance)
    status = _with(status, **fields) if fields is not None else _with(status, instance_error=reason)
    fields, reason = attempt(f"{instance_id} metrics", metrics)
    return _with(status, **fields) if fields is not None else _with(status, metrics_error=reason)


# ─── search ─────────────────────────────────────────────────────────────────


def _doc_count() -> int:
    if not settings.OPENSEARCH_ENDPOINT:
        raise Skip("not_configured")
    from api.services import opensearch

    counted = opensearch.client().count(index=settings.OPENSEARCH_INDEX, request_timeout=4)
    return int(counted.get("count", 0))


def _search() -> SearchStatus:
    # The collection carries the deployment's prefix as its name.
    base = SearchStatus(collection=settings.resource_prefix, index=settings.OPENSEARCH_INDEX)

    def read() -> Dict[str, Any]:
        # By name: the task role's grant is conditioned on `aoss:collection`, the name.
        resp = aws_clients.opensearch_serverless().batch_get_collection(names=[base.collection])
        details = resp.get("collectionDetails") or []
        if not details:
            raise Skip("not_found")
        detail = details[0]
        return {
            "status": detail.get("status"),
            "type": detail.get("type"),
            "standby_replicas": detail.get("standbyReplicas"),
        }

    status = _read("search collection", base, read)
    count, count_reason = attempt("search index count", _doc_count)
    return _with(status, doc_count=count, doc_count_error=count_reason)


# ─── edge and auth (us-east-1) ──────────────────────────────────────────────


@functools.lru_cache(maxsize=1)
def _distribution_id() -> str:
    """The distribution's id: the environment, else the parameter EdgeStack writes.
    Kept once read (a failure is not kept)."""
    if settings.cloudfront_distribution_id:
        return settings.cloudfront_distribution_id
    name = f"/{settings.resource_prefix}/edge/distribution-id"
    return str(aws_clients.ssm_edge().get_parameter(Name=name)["Parameter"]["Value"])


def _edge() -> EdgeStatus:
    def read() -> Dict[str, Any]:
        # By its own id, never through list_distributions: that returns every
        # distribution of the account, other projects' origin headers included.
        distribution = aws_clients.cloudfront().get_distribution(Id=_distribution_id())["Distribution"]
        config = distribution.get("DistributionConfig") or {}
        # Field by field: `config["Origins"]` carries the X-Origin-Verify value.
        return {
            "status": distribution.get("Status"),
            "enabled": config.get("Enabled"),
            "aliases": (config.get("Aliases") or {}).get("Items") or [],
            "price_class": config.get("PriceClass"),
            "http_version": config.get("HttpVersion"),
        }

    return _read("cloudfront distribution", EdgeStatus(), read)


def _auth() -> AuthStatus:
    base = AuthStatus(mode="demo_public" if settings.demo_public_mode else "cognito")
    pool_id = settings.cognito_user_pool_id

    def read() -> Dict[str, Any]:
        if not pool_id:
            raise Skip("not_configured")
        pool = aws_clients.cognito_idp().describe_user_pool(UserPoolId=pool_id)["UserPool"]
        return {
            "pool_name": pool.get("Name"),
            "estimated_users": pool.get("EstimatedNumberOfUsers"),
            "mfa": pool.get("MfaConfiguration"),
        }

    return _read("cognito user pool", base, read)


# ─── storage ────────────────────────────────────────────────────────────────

# role → the environment variable that names the bucket (ComputeStack sets them).
_BUCKETS = (
    ("raw-docs", "RAW_DOCS_BUCKET"),
    ("uploads", "UPLOADS_BUCKET"),
    ("synthetic-data", "SYNTHETIC_DATA_BUCKET"),
)


def _storage() -> StorageStatus:
    named = [(role, os.environ.get(env, "")) for role, env in _BUCKETS]
    base = StorageStatus(buckets=[Bucket(role=role) for role, _ in named])

    def read() -> Dict[str, Any]:
        if not any(name for _, name in named):
            raise Skip("not_configured")
        queries: Dict[str, Tuple[str, str, List[Dict[str, str]], int, str]] = {}
        for i, (_, name) in enumerate(named):
            if not name:
                continue
            bucket = {"Name": "BucketName", "Value": name}
            queries[f"size{i}"] = (
                "AWS/S3", "BucketSizeBytes",
                [bucket, {"Name": "StorageType", "Value": "StandardStorage"}], 86400, "Average",
            )
            queries[f"objects{i}"] = (
                "AWS/S3", "NumberOfObjects",
                [bucket, {"Name": "StorageType", "Value": "AllStorageTypes"}], 86400, "Average",
            )
        # S3 publishes these once a day, so the window is three days.
        latest = _latest(queries, minutes=3 * 24 * 60)
        buckets = []
        for i, (role, _) in enumerate(named):
            size, objects = latest.get(f"size{i}"), latest.get(f"objects{i}")
            buckets.append(Bucket(
                role=role,
                size_gb=round(size / (1024 ** 3), 2) if size is not None else None,
                objects=int(objects) if objects is not None else None,
            ))
        return {"buckets": buckets}

    return _read("s3 bucket metrics", base, read)


# ─── ai ─────────────────────────────────────────────────────────────────────


def _ai() -> AiStatus:
    from api.services import code_interpreter

    return AiStatus(
        chat_model=settings.BEDROCK_CHAT_MODEL_ID,
        chat_effort=settings.sonnet_effort or "default",
        embed_model=settings.BEDROCK_EMBED_MODEL_ID,
        rerank=bool(settings.BEDROCK_RERANKER_INFERENCE_PROFILE_ARN),
        guardrail=bool(settings.BEDROCK_GUARDRAIL_ID),
        guardrail_version="DRAFT" if settings.BEDROCK_GUARDRAIL_ID else None,
        knowledge_base=bool(settings.BEDROCK_KB_ID),
        memory=bool(settings.AGENTCORE_MEMORY_ID),
        compute="local" if code_interpreter.unavailable_reason() else "sandbox",
    )


# ─── the page ───────────────────────────────────────────────────────────────


def _auth_unread(reason: ProbeError) -> AuthStatus:
    return AuthStatus(mode="demo_public" if settings.demo_public_mode else "cognito", error=reason)


# Field of InfraStatus → its read, and what the field holds when the read gave no answer.
_PROBES: Dict[str, Tuple[Callable[[], BaseModel], Callable[[ProbeError], BaseModel]]] = {
    "compute": (_compute, lambda reason: ComputeStatus(error=reason)),
    "graph": (_graph, lambda reason: GraphStatus(error=reason)),
    "search": (_search, lambda reason: SearchStatus(error=reason)),
    "edge": (_edge, lambda reason: EdgeStatus(error=reason)),
    "auth": (_auth, _auth_unread),
    "storage": (_storage, lambda reason: StorageStatus(error=reason)),
}

_pool = concurrent.futures.ThreadPoolExecutor(
    max_workers=len(_PROBES), thread_name_prefix="infra-status"
)
_cache_lock = threading.Lock()
_cache: Optional[Tuple[float, InfraStatus]] = None


def gather(
    pool: concurrent.futures.Executor,
    probes: Dict[str, Tuple[Callable[[], BaseModel], Callable[[ProbeError], BaseModel]]],
    deadline_s: float,
    what: str,
) -> Dict[str, BaseModel]:
    """Every probe's answer under one deadline. A probe that is late is
    ``unreachable``; one that raised is ``error`` and does not take the others
    with it. Shared with the store read (services/store_contents.py)."""
    futures = {name: pool.submit(read) for name, (read, _) in probes.items()}
    deadline = time.monotonic() + deadline_s
    groups: Dict[str, BaseModel] = {}
    for name, future in futures.items():
        empty = probes[name][1]
        try:
            groups[name] = future.result(timeout=max(0.0, deadline - time.monotonic()))
        except concurrent.futures.TimeoutError:
            log.warning("%s: %s gave no answer within %s s", what, name, deadline_s)
            groups[name] = empty("unreachable")
        except Exception:
            log.exception("%s: %s raised", what, name)
            groups[name] = empty("error")
    return groups


def _collect() -> InfraStatus:
    checked_at = _dt.datetime.now(_dt.timezone.utc)
    groups = gather(_pool, _PROBES, _DEADLINE_S, "infra status")
    return InfraStatus(
        checked_at=_iso(checked_at) or "",
        cache_ttl_s=CACHE_TTL_S,
        ai=_ai(),
        **groups,  # type: ignore[arg-type]
    )


def collect() -> InfraStatus:
    """Every group, read now or at most ``CACHE_TTL_S`` ago. One caller reads; a
    caller that arrives meanwhile waits for that result instead of asking AWS again."""
    global _cache
    with _cache_lock:
        if _cache is not None and time.monotonic() - _cache[0] < CACHE_TTL_S:
            return _cache[1]
        status = _collect()
        _cache = (time.monotonic(), status)
        return status


def reset_cache() -> None:
    """Forget the kept result and the distribution id read once (tests)."""
    global _cache
    with _cache_lock:
        _cache = None
    _distribution_id.cache_clear()
