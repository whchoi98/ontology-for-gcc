"""boto3 client factories — cached for reuse across requests.

Go through these factories instead of calling ``boto3.client(...)`` inline:
client creation is not thread-safe (the ops reads fan out on worker threads),
and a client per call resolves credentials again every time.
"""
from __future__ import annotations
import functools
import threading
from typing import Optional

import boto3
from botocore.config import Config

from api.config import settings

# lru_cache does not serialise a cache miss, so two threads hitting a cold
# factory would build clients on the shared session at the same time.
_CREATE_LOCK = threading.Lock()


@functools.lru_cache(maxsize=1)
def session() -> boto3.Session:
    """Shared boto3 Session — region pinned from settings."""
    return boto3.Session(region_name=settings.aws_region)


def _client(service: str, region: Optional[str] = None, **kwargs):
    with _CREATE_LOCK:
        return session().client(service, region_name=region or settings.aws_region, **kwargs)


@functools.lru_cache(maxsize=8)
def bedrock_runtime():
    return _client("bedrock-runtime")


@functools.lru_cache(maxsize=8)
def bedrock_agent_runtime():
    return _client("bedrock-agent-runtime")


@functools.lru_cache(maxsize=8)
def secretsmanager():
    return _client("secretsmanager")


@functools.lru_cache(maxsize=8)
def s3():
    return _client("s3")


# Ops status reads (api/services/infra_status.py): one describe call per resource,
# each on its own thread under a shared deadline. No retry — the page is refreshed
# by hand, and a retry would only make a blackholed endpoint outlast that deadline.
_STATUS_CONFIG = Config(
    connect_timeout=2,
    read_timeout=4,
    retries={"mode": "standard", "max_attempts": 1},
)


@functools.lru_cache(maxsize=8)
def ecs():
    return _client("ecs", config=_STATUS_CONFIG)


@functools.lru_cache(maxsize=8)
def rds():
    """Management API of the Neptune cluster (Neptune shares the RDS one)."""
    return _client("rds", config=_STATUS_CONFIG)


@functools.lru_cache(maxsize=8)
def cloudwatch():
    return _client("cloudwatch", config=_STATUS_CONFIG)


@functools.lru_cache(maxsize=8)
def opensearch_serverless():
    return _client("opensearchserverless", config=_STATUS_CONFIG)


# EdgeStack lives in us-east-1: the distribution, the user pool and the parameter
# that names the distribution.
@functools.lru_cache(maxsize=8)
def cloudfront():
    return _client("cloudfront", region=settings.cognito_region, config=_STATUS_CONFIG)


@functools.lru_cache(maxsize=8)
def cognito_idp():
    return _client("cognito-idp", region=settings.cognito_region, config=_STATUS_CONFIG)


@functools.lru_cache(maxsize=8)
def ssm_edge():
    return _client("ssm", region=settings.cognito_region, config=_STATUS_CONFIG)
