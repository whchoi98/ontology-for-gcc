"""AgentCore Memory — conversation events in, long-term records out.

Not in use until a memory is provisioned: AiStack exports a placeholder id, which
`settings.AGENTCORE_MEMORY_ID` reads as unset, and both calls are then no-ops
that touch nothing.

With an id configured the calls go to the `bedrock-agentcore` data plane
(CreateEvent, RetrieveMemoryRecords). The first failure — a boto3 without that
service, a missing IAM grant, a wrong id — is logged once with its reason and
turns the store off for the life of the process, so a chat turn does not pay
for a failing call on every message. `unavailable_reason()` says which it is.
"""
from __future__ import annotations

import datetime as _dt
import logging
import threading
from functools import lru_cache
from typing import List, Optional

from api.aws_clients import session

log = logging.getLogger("gcc.agentcore")

_ROLES = {"user": "USER", "assistant": "ASSISTANT", "tool": "TOOL"}

_lock = threading.Lock()
_failed: Optional[str] = None  # why the store was turned off, once a call failed


@lru_cache(maxsize=1)
def _client():
    return session().client("bedrock-agentcore")


def _ns_long(persona_id: str, cust_id: Optional[str]) -> str:
    return f'/long/{persona_id}/{cust_id or "anon"}'


def unavailable_reason(memory_id: str) -> Optional[str]:
    """Why memory is not used, or None when it is: ``not_configured`` (no id), or
    the type of the error that turned it off."""
    if not memory_id:
        return "not_configured"
    return _failed


def _turn_off(what: str, exc: BaseException) -> None:
    global _failed
    with _lock:
        if _failed is not None:
            return
        _failed = type(exc).__name__
    # The type only: the message can carry the memory ARN.
    log.warning("agentcore memory: %s failed (%s) — memory is off for this process", what, _failed)


def reset() -> None:
    """Forget a recorded failure (tests)."""
    global _failed
    with _lock:
        _failed = None


def write_event(
    memory_id: str,
    persona_id: str,
    session_id: str,
    role: str,
    content: str,
    cust_id: Optional[str] = None,
) -> None:
    """Append one conversational event to the actor's session."""
    if unavailable_reason(memory_id):
        return
    try:
        _client().create_event(
            memoryId=memory_id,
            actorId=cust_id or "anon",
            sessionId=session_id,
            eventTimestamp=_dt.datetime.now(_dt.timezone.utc),
            payload=[
                {"conversational": {
                    "role": _ROLES.get(role.lower(), "OTHER"),
                    "content": {"text": content},
                }},
            ],
        )
    except Exception as exc:  # chat goes on without memory
        _turn_off("create_event", exc)


def recall(
    memory_id: str,
    persona_id: str,
    session_id: str,
    query: str,
    cust_id: Optional[str] = None,
    limit: int = 5,
) -> List[dict]:
    """Semantic search over the actor's long-term namespace."""
    if unavailable_reason(memory_id) or not query:
        return []
    try:
        resp = _client().retrieve_memory_records(
            memoryId=memory_id,
            namespace=_ns_long(persona_id, cust_id),
            searchCriteria={"searchQuery": query, "topK": limit},
        )
    except Exception as exc:
        _turn_off("retrieve_memory_records", exc)
        return []
    return [record.get("content", {}) for record in resp.get("memoryRecordSummaries") or []]
