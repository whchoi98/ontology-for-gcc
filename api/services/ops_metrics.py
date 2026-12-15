"""Plan 5 Task 5.3.1 — Operational metrics for the ops console.

In-process buffer for guardrail violations + Neptune count probes + agent trace tail.
Defensive — Neptune unreachable returns -1; no exception leaks.
"""
from __future__ import annotations
import logging
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from typing import Iterable

log = logging.getLogger("gcc.ops_metrics")

# guardrail violation 누적 (in-process — Plan 5에선 단순 buffer)
_GUARDRAIL_BUF: deque = deque(maxlen=200)


def push_guardrail(source: str, violations: Iterable[str], snippet: str) -> None:
    """Hook called by chat router on each guardrail INPUT/OUTPUT decision."""
    _GUARDRAIL_BUF.append({
        'source': source,
        'violations': list(violations),
        'snippet': (snippet or '')[:120],
    })


# Counts change only on a data reload; the home page and the ops console ask
# for them on every open.
_INGEST_TTL_S = 60.0
_ingest_cache: dict = {'at': 0.0, 'value': None}
_ingest_lock = threading.Lock()


def _count_label(label: str) -> int:
    """Node count of one label; -1 when Neptune did not answer."""
    try:
        from api.services.neptune import open_cypher
        # `label` comes from the object registry, never from a request.
        res = open_cypher(query=f'MATCH (n:{label}) RETURN count(n) AS c', parameters={})
        return int(res.get('results', [{}])[0].get('c', 0))
    except Exception:
        return -1


def ingest_counts() -> dict:
    """Per-class Neptune node count for the 25 classes of the object registry.

    Labels come from ``_TYPE_REGISTRY`` (api/routers/objects.py), so a class is
    counted by the label it is loaded under (``Survey``, ``CampaignSMS``), not
    by its schema name. Each entry carries ``class`` (the label), ``slug`` and
    ``count`` (-1 when Neptune did not answer). The 25 counts run in parallel
    and are cached for a minute; a result with a failed count is not cached.
    """
    now = time.monotonic()
    with _ingest_lock:
        cached = _ingest_cache['value']
        if cached is not None and now - _ingest_cache['at'] < _INGEST_TTL_S:
            return cached

    from api.routers.objects import _TYPE_REGISTRY
    specs = [(slug, spec['label']) for slug, spec in _TYPE_REGISTRY.items()]
    with ThreadPoolExecutor(max_workers=8) as pool:
        counts = list(pool.map(lambda s: _count_label(s[1]), specs))
    value = {'counts': [
        {'class': label, 'slug': slug, 'count': cnt}
        for (slug, label), cnt in zip(specs, counts)
    ]}
    if all(c >= 0 for c in counts):
        with _ingest_lock:
            _ingest_cache.update(at=now, value=value)
    return value


def memory_snapshot(persona_id: str = 'marketing', limit: int = 10) -> dict:
    """The query the memory view would run. Listing AgentCore Memory events
    is not implemented, and the note says so (the ops console shows it)."""
    return {
        'note': '조회 조건만 돌려줍니다. AgentCore Memory 이벤트 목록 조회는 구현되어 있지 않습니다',
        'persona_id': persona_id,
        'limit': limit,
    }


def eval_scoreboard() -> dict:
    """The scoreboard saved at ``.harness-eval/eval-latest.json``, when there is one.

    Nothing writes that file today (scripts/eval_wow_queries.py prints its
    result) and the image does not carry it, so the note says what is missing.
    """
    import json
    from pathlib import Path
    p = Path('.harness-eval/eval-latest.json')
    if not p.exists():
        return {'scenarios': [], 'overall_pass_pct': 0,
                'note': '저장된 평가 결과가 없습니다. 평가 결과를 '
                        '.harness-eval/eval-latest.json으로 저장하는 절차가 아직 없습니다'}
    try:
        return json.loads(p.read_text(encoding='utf-8'))
    except Exception as e:
        log.warning("eval scoreboard unreadable: %s: %s", type(e).__name__, e)
        return {'scenarios': [], 'overall_pass_pct': 0, 'error': type(e).__name__}


def trace_timeline(limit: int = 100) -> dict:
    """The last ``limit`` tool calls of this task's ring buffer, oldest first.

    ``total`` is how many calls the buffer holds, so a caller that asks for
    a few (the ops overview polls every 3s) can still number and count them.
    """
    try:
        from api.services.agent import get_trace_buf
        buf = get_trace_buf()
        return {'trace': buf[-limit:], 'total': len(buf)}
    except Exception as e:
        log.warning("trace buffer unreadable: %s: %s", type(e).__name__, e)
        return {'trace': [], 'total': 0, 'error': type(e).__name__}


def guardrail_log() -> dict:
    return {'guardrail': list(_GUARDRAIL_BUF)}
