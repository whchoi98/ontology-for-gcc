"""Plan 3 Task 3.4.2 — dispatch trace buffer + unknown tool fallback."""
from __future__ import annotations
from unittest.mock import patch

from api.services.agent import dispatch, _TRACE_BUF


def test_dispatch_unknown_tool():
    out = dispatch('nope', {}, persona_id='marketing', session_id='s', cust_id=None)
    assert 'error' in out


def test_dispatch_logs_to_trace_buffer():
    _TRACE_BUF.clear()
    with patch(
        'api.services.tools.semantic_search.run',
        return_value={'ok': True},
    ):
        dispatch(
            'semantic_search', {'query': 'x'},
            persona_id='marketing', session_id='s', cust_id=None,
        )
    assert len(_TRACE_BUF) == 1
    assert _TRACE_BUF[0]['tool'] == 'semantic_search'


# ---- tool results handed back to the model ----------------------------------

import json
from datetime import date
from decimal import Decimal

from api.services.agent import MAX_TOOL_RESULT_BYTES, bound_tool_result


def test_small_result_passes_unchanged():
    out = {'rows': [{'sido': '서울', 'n': 412}]}
    assert bound_tool_result('t', out) == out


def test_non_dict_result_is_wrapped():
    assert bound_tool_result('t', [1, 2]) == {'result': [1, 2]}
    assert bound_tool_result('t', None) == {'result': None}


def test_values_json_cannot_carry_are_stringified():
    out = bound_tool_result('t', {'day': date(2026, 12, 13), 'amt': Decimal('1.5')})
    assert out == {'day': '2026-12-13', 'amt': '1.5'}
    json.dumps(out)


def test_oversized_result_becomes_a_bounded_preview():
    big = {'rows': [{'cust_id': f'C{i:07d}', 'memo': '가나다라마바사' * 20} for i in range(2000)]}
    out = bound_tool_result('t', big)
    assert out['truncated'] is True
    assert out['original_bytes'] > MAX_TOOL_RESULT_BYTES
    assert len(json.dumps(out, ensure_ascii=False).encode('utf-8')) <= MAX_TOOL_RESULT_BYTES
    assert out['preview'].startswith('{"rows"')


def test_a_tool_that_raises_becomes_an_error_result():
    with patch('api.services.tools.semantic_search.run', side_effect=RuntimeError('opensearch down')):
        out = dispatch('semantic_search', {'query': 'x'}, persona_id='marketing', session_id='s', cust_id=None)
    assert 'error' in out


def test_dispatch_bounds_the_tool_result():
    big = {'rows': ['x' * 100] * 1000}
    with patch('api.services.tools.semantic_search.run', return_value=big):
        out = dispatch('semantic_search', {'query': 'x'}, persona_id='marketing', session_id='s', cust_id=None)
    assert out['truncated'] is True
