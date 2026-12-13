"""api/services/ops_metrics.py — per-class node counts for the home page."""
from __future__ import annotations
from unittest.mock import patch

import pytest

from api.routers.objects import _TYPE_REGISTRY
from api.services import ops_metrics


@pytest.fixture(autouse=True)
def _fresh_cache():
    ops_metrics._ingest_cache.update(at=0.0, value=None)
    yield
    ops_metrics._ingest_cache.update(at=0.0, value=None)


def test_counts_every_registry_class_by_its_neptune_label():
    seen: list[str] = []

    def count(label):
        seen.append(label)
        return 7

    with patch('api.services.ops_metrics._count_label', side_effect=count):
        out = ops_metrics.ingest_counts()

    assert len(out['counts']) == len(_TYPE_REGISTRY) == 25
    assert sorted(seen) == sorted(spec['label'] for spec in _TYPE_REGISTRY.values())
    by_slug = {c['slug']: c for c in out['counts']}
    # loaded under a label that differs from the schema class name
    assert by_slug['survey_response']['class'] == 'Survey'
    assert by_slug['campaign_sms']['class'] == 'CampaignSMS'
    assert all(c['count'] == 7 for c in out['counts'])


def test_a_complete_result_is_cached():
    with patch('api.services.ops_metrics._count_label', return_value=3) as count:
        first = ops_metrics.ingest_counts()
        second = ops_metrics.ingest_counts()
    assert first is second
    assert count.call_count == 25


def test_a_result_with_a_failed_count_is_not_cached():
    with patch('api.services.ops_metrics._count_label', return_value=-1) as count:
        out = ops_metrics.ingest_counts()
        ops_metrics.ingest_counts()
    assert all(c['count'] == -1 for c in out['counts'])
    assert count.call_count == 50


# ---- tool-call trace ---------------------------------------------------------

def test_trace_timeline_returns_the_last_calls_and_the_buffer_total():
    from api.services import agent

    agent._TRACE_BUF.clear()
    for i in range(5):
        agent.trace_log(f'tool{i}', {'i': i}, {'ok': True}, ms=i)
    try:
        out = ops_metrics.trace_timeline(limit=2)
    finally:
        agent._TRACE_BUF.clear()

    assert out['total'] == 5
    assert [e['tool'] for e in out['trace']] == ['tool3', 'tool4']   # oldest first
    assert set(out['trace'][0]) == {'tool', 'input', 'output', 'ms', 'ts'}
    assert out['trace'][0]['ts'] > 1_600_000_000                      # epoch seconds
