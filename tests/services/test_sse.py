"""api/services/sse.py — the terminal `final` event and sync generators."""
from __future__ import annotations
import asyncio
import json
import threading

from api.services.sse import sse_event, stream_phases


def _collect(phases) -> list[dict]:
    async def run():
        return [chunk async for chunk in stream_phases(phases)]
    return [json.loads(c[len('data: '):]) for c in asyncio.run(run())]


def test_sse_event_shape_keeps_korean_readable():
    assert sse_event('delta', {'text': '가'}) == 'data: {"type": "delta", "data": {"text": "가"}}\n\n'


def test_async_generator_ends_with_final_ok():
    async def gen():
        yield ('phase', {'name': 'a'})
        yield ('result', {'n': 1})

    events = _collect(gen())
    assert [e['type'] for e in events] == ['phase', 'result', 'final']
    assert events[-1]['data'] == {'ok': True}


def test_sync_generator_runs_off_the_event_loop_thread():
    main = threading.get_ident()
    ran_on: list[int] = []

    def gen():
        ran_on.append(threading.get_ident())
        yield ('delta', {'text': 'x'})

    events = _collect(gen())
    assert [e['type'] for e in events] == ['delta', 'final']
    assert ran_on and ran_on[0] != main


def test_failure_final_does_not_carry_the_exception_text():
    def gen():
        yield ('phase', {'name': 'a'})
        raise RuntimeError('neptune endpoint db-123.cluster.internal refused')

    events = _collect(gen())
    assert events[0]['type'] == 'phase'
    final = events[-1]
    assert final['type'] == 'final'
    assert final['data']['ok'] is False
    assert final['data']['error_type'] == 'RuntimeError'
    assert 'db-123' not in json.dumps(final, ensure_ascii=False)
