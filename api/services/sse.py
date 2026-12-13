"""SSE event helper — type/data 어휘 retail 호환.

Frontend의 streamSSE<T>가 generic하게 소비.
Event types: 'phase' | 'delta' | 'log' | 'final' | 'result'.
"""
from __future__ import annotations
import json
import logging
from typing import Any, AsyncIterator, Iterator, Union

from starlette.concurrency import iterate_in_threadpool

log = logging.getLogger("gcc.sse")

EventType = str  # 'phase' | 'delta' | 'log' | 'final' | 'result'


def sse_event(type_: EventType, data: Any) -> str:
    """Format a single SSE message line as ``data: {json}\\n\\n``."""
    payload = json.dumps({'type': type_, 'data': data}, ensure_ascii=False)
    return f'data: {payload}\n\n'


async def stream_phases(phases: Union[AsyncIterator, Iterator]) -> AsyncIterator[str]:
    """Wrap an iterator of (type, data) tuples into an SSE byte stream.

    ``phases`` is an async generator or a plain one. A plain generator is
    iterated in a worker thread, so its blocking steps (Bedrock stream, Neptune
    query) do not hold the event loop.

    Always emits a terminal ``final`` event (ok=True on success, ok=False on error).
    The stack trace goes to CloudWatch; the client gets a fixed sentence and the
    exception type, not the exception text (it can carry endpoints and ARNs).
    """
    try:
        if hasattr(phases, '__aiter__'):
            async for ev in phases:
                yield sse_event(*ev)
        else:
            async for ev in iterate_in_threadpool(phases):
                yield sse_event(*ev)
        yield sse_event('final', {'ok': True})
    except Exception as e:
        log.exception("stream_phases failed: %s: %s", type(e).__name__, e)
        yield sse_event('final', {
            'ok': False,
            'error': '요청을 처리하는 중 오류가 발생했습니다',
            'error_type': type(e).__name__,
        })
