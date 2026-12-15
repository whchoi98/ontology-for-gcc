"""Ops router — what the API task itself knows about its work.

Each endpoint reads this task's memory or Neptune: per-class node counts, the
guardrail decisions and tool calls of the ring buffers, the saved evaluation
result. Nothing here is sample data — an endpoint with nothing to show says so
in `note`.

The AWS resources and the store contents are in `ops_resources.py`.
"""
from __future__ import annotations

from fastapi import APIRouter, Query

from api.services import ops_metrics as _opsm

router = APIRouter(tags=["ops"])


@router.get("/ops/live/ingest")
def ops_ingest_live() -> dict:
    return _opsm.ingest_counts()


@router.get("/ops/live/memory")
def ops_memory_live() -> dict:
    return _opsm.memory_snapshot()


@router.get("/ops/live/eval")
def ops_eval_live() -> dict:
    return _opsm.eval_scoreboard()


@router.get("/ops/live/trace")
def ops_trace_live(limit: int = Query(100, ge=1, le=200)) -> dict:
    return _opsm.trace_timeline(limit)


@router.get("/ops/live/guardrail")
def ops_guardrail_live() -> dict:
    return _opsm.guardrail_log()
