"""TOOL_SPECS 단일 등록점 + dispatch + 트레이스 ring buffer.

Plan 3 Task 3.4.1 / ADR 0006. Replaces the legacy mfg-template AgentRunner.
"""
from __future__ import annotations
import json
import logging
import time
from collections import deque
from typing import Any, Optional

log = logging.getLogger("gcc.agent")

_TRACE_BUF: deque = deque(maxlen=200)

# Backstop for every tool result. An unbounded result is echoed into the next
# Converse request as a toolResult (ValidationException / context overflow).
MAX_TOOL_RESULT_BYTES = 40_000


def bound_tool_result(name: str, result: Any) -> dict:
    """``result`` as a JSON object the model can take: unchanged when small,
    otherwise a truncated preview with a marker the model can reason about."""
    if not isinstance(result, dict):
        result = {'result': result}
    try:
        encoded = json.dumps(result, ensure_ascii=False, default=str)
    except (TypeError, ValueError) as e:
        return {'error': f'tool result not serializable: {type(e).__name__}'}
    size = len(encoded.encode('utf-8'))
    if size <= MAX_TOOL_RESULT_BYTES:
        # Round-trip so values json can only stringify (datetime, Decimal)
        # reach Bedrock as JSON.
        return json.loads(encoded)
    log.warning("tool %s result truncated: %d bytes > %d", name, size, MAX_TOOL_RESULT_BYTES)
    # Character slice, then trim until the UTF-8 encoding fits.
    preview = encoded[:MAX_TOOL_RESULT_BYTES]
    while len(preview.encode('utf-8')) > MAX_TOOL_RESULT_BYTES - 512:
        preview = preview[: int(len(preview) * 0.9)]
    return {
        'truncated': True,
        'original_bytes': size,
        'preview': preview,
        'note': 'Tool result exceeded the size limit and was truncated; '
                'narrow the request (fewer rows / fields) if more detail is needed.',
    }


def trace_log(name: str, input: dict, output: Any, ms: int) -> None:
    """One tool call: ``ts`` is the epoch second it finished, ``ms`` how long it ran."""
    _TRACE_BUF.append({
        'tool': name, 'input': input, 'output': output, 'ms': ms,
        'ts': round(time.time(), 3),
    })


def get_trace_buf() -> list:
    return list(_TRACE_BUF)


TOOL_SPECS: list = [
    {'toolSpec': {
        'name': 'memory_recall',
        'description': (
            'AgentCore Memory의 long-term namespace에서 의미적으로 관련된 과거 대화·인사이트를 '
            '회상한다. 마케터가 "지난번에 말씀드렸던..." 처럼 컨텍스트 회복할 때 사용.'
        ),
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'query': {'type': 'string'},
                'top_k': {'type': 'integer', 'default': 5},
            },
            'required': ['query'],
        }},
    }},
    {'toolSpec': {
        'name': 'neptune_subgraph',
        'description': (
            '특정 노드 ID를 시드로 1-hop 또는 2-hop subgraph를 가져온다. '
            '페르소나·시나리오에 적합한 cohort 필터(data_depth)를 자동 적용.'
        ),
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'seed_ids': {'type': 'array', 'items': {'type': 'string'}},
                'hops': {'type': 'integer', 'default': 1},
            },
            'required': ['seed_ids'],
        }},
    }},
    {'toolSpec': {
        'name': 'semantic_search',
        'description': '자연어 query로 의미 검색 (시나리오 A 재사용). 결과는 reranked 문서 리스트.',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'query': {'type': 'string'},
                'size': {'type': 'integer', 'default': 10},
            },
            'required': ['query'],
        }},
    }},
    {'toolSpec': {
        'name': 'kb_lookup',
        'description': 'Bedrock Knowledge Base에서 정책·약관·매뉴얼 문서 조회.',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'query': {'type': 'string'},
                'top_k': {'type': 'integer', 'default': 3},
            },
            'required': ['query'],
        }},
    }},
    {'toolSpec': {
        'name': 'customer_lookup',
        'description': '비식별고객번호로 단일 고객 노드 + 주요 행동 요약 (최근 거래·약관·앱 활동).',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {'cust_id': {'type': 'string'}},
            'required': ['cust_id'],
        }},
    }},
    {'toolSpec': {
        'name': 'cluster_predict',
        'description': '고객 set의 클러스터 분포·각 클러스터의 행동 특징 요약 반환. 시나리오 E와 연계.',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'cust_ids': {'type': 'array', 'items': {'type': 'string'}},
            },
            'required': ['cust_ids'],
        }},
    }},
    {'toolSpec': {
        'name': 'nearest_stations',
        'description': '위경도·반경(km)을 받아 haversine k-NN으로 GSC + 경쟁사 주유소 반환.',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'lat': {'type': 'number'},
                'lon': {'type': 'number'},
                'radius_km': {'type': 'number', 'default': 5.0},
                'k': {'type': 'integer', 'default': 10},
            },
            'required': ['lat', 'lon'],
        }},
    }},
    {'toolSpec': {
        'name': 'campaign_simulator',
        'description': (
            '쿠폰 액수·타겟 cohort를 받아 예상 전환률·매출·ROI 시뮬레이션. '
            'CampaignAggregation의 사전계산 KPI를 reference.'
        ),
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'coupon_amt': {'type': 'integer'},
                'target_segment_id': {'type': 'string'},
                'duration_days': {'type': 'integer', 'default': 30},
            },
            'required': ['coupon_amt', 'target_segment_id'],
        }},
    }},
    {'toolSpec': {
        'name': 'lookalike_expand',
        'description': '시드 고객 set에서 임베딩 유사도 상위 X% 추출 (시나리오 F와 연계).',
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'seed_cust_ids': {'type': 'array', 'items': {'type': 'string'}},
                'top_pct': {'type': 'number', 'default': 0.20},
            },
            'required': ['seed_cust_ids'],
        }},
    }},
    {'toolSpec': {
        'name': 'behavior_change_detect',
        'description': (
            '시계열 행동 변화 패턴 자동 검출 (디젤→고급휘발유 전환, PM+M 92 RON 혼유 등). '
            'PDF 3페이지의 시그니처 인사이트.'
        ),
        'inputSchema': {'json': {
            'type': 'object',
            'properties': {
                'pattern': {
                    'type': 'string',
                    'enum': ['fuel_grade_transition', 'pm_m_mixing', 'app_signup_after_install'],
                },
                'cohort_filter': {
                    'type': 'array',
                    'items': {'type': 'string'},
                    'description': 'data_depth filter (e.g. ["deep-history"])',
                },
            },
            'required': ['pattern'],
        }},
    }},
]
assert len({t['toolSpec']['name'] for t in TOOL_SPECS}) == 10, '10 unique tools required'


def available_tool_specs() -> list:
    """TOOL_SPECS without the tools whose store is not provisioned.

    `memory_recall` and `kb_lookup` can only answer "nothing" until an AgentCore
    Memory and a Knowledge Base exist; offering them costs the model a tool round
    for an empty result. The registry itself stays whole (`dispatch` still routes
    all ten).
    """
    from api.config import settings
    from api.services import agentcore

    absent = set()
    if agentcore.unavailable_reason(settings.AGENTCORE_MEMORY_ID):
        absent.add('memory_recall')
    if not settings.BEDROCK_KB_ID:
        absent.add('kb_lookup')
    return [t for t in TOOL_SPECS if t['toolSpec']['name'] not in absent]


def dispatch(
    name: str,
    input: dict,
    persona_id: str,
    session_id: str,
    cust_id: Optional[str],
) -> dict:
    """Route a single tool call to the matching `tools/<name>.py` module.

    Records every call into ``_TRACE_BUF`` (with ms duration) and returns the
    tool's output as a JSON object, bounded by ``MAX_TOOL_RESULT_BYTES``.
    An unknown tool name or a tool that raises produces ``{'error': ...}``.
    """
    import time
    t0 = time.monotonic()
    from api.services.tools import (
        memory_recall, neptune_subgraph, semantic_search, kb_lookup,
        customer_lookup, cluster_predict, nearest_stations,
        campaign_simulator, lookalike_expand, behavior_change_detect,
    )
    routes = {
        'memory_recall': memory_recall.run,
        'neptune_subgraph': neptune_subgraph.run,
        'semantic_search': semantic_search.run,
        'kb_lookup': kb_lookup.run,
        'customer_lookup': customer_lookup.run,
        'cluster_predict': cluster_predict.run,
        'nearest_stations': nearest_stations.run,
        'campaign_simulator': campaign_simulator.run,
        'lookalike_expand': lookalike_expand.run,
        'behavior_change_detect': behavior_change_detect.run,
    }
    fn = routes.get(name)
    if not fn:
        return {'error': f'unknown tool: {name}'}
    try:
        out = fn(input, persona_id=persona_id, session_id=session_id, cust_id=cust_id)
    except Exception as e:
        # The model gets the failure as the tool's result and can say so or try
        # another tool; the turn goes on.
        log.warning("tool %s raised: %s: %s", name, type(e).__name__, e)
        out = {'error': f'{type(e).__name__}: {str(e)[:300]}'}
    out = bound_tool_result(name, out)
    ms = int((time.monotonic() - t0) * 1000)
    trace_log(name, input, out, ms)
    return out
