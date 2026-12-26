"""/api/chat SSE — one turn end to end, with Bedrock, memory and guardrail mocked.

Covers what Claude Sonnet 5.5 and 5.6 changed for the loop (ADR-0023): reasoning blocks
replayed unchanged, stop reasons other than ``end_turn``, and a guardrail block
that reaches neither the model nor the memory store.
"""
from __future__ import annotations
import json
import os
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

os.environ.setdefault('DEMO_PUBLIC_MODE', 'true')

from fastapi.testclient import TestClient

from api.main import app
from api.routers import chat as chat_router
from api.routers.chat import HISTORY_MAX_MESSAGES, MESSAGE_MAX_CHARS, _history
from api.services.guardrails import GuardrailVerdict

client = TestClient(app)


def _pass(text, source='INPUT'):
    return GuardrailVerdict(text)


@contextmanager
def _mocked(stream, guardrail=_pass, dispatch=None):
    """Patch the chat router's collaborators at the import site."""
    converse = MagicMock(side_effect=stream)
    write = MagicMock()
    followups = MagicMock(return_value=['다음 질문'])
    tool = MagicMock(side_effect=dispatch or (lambda *a, **k: {'ok': True}))
    with patch('api.routers.chat.converse_stream', converse), \
         patch('api.routers.chat.write_event', write), \
         patch('api.routers.chat.guardrail_check', side_effect=guardrail), \
         patch('api.routers.chat.generate_followups', followups), \
         patch('api.routers.chat.dispatch', tool), \
         patch('api.routers.chat.push_guardrail'):
        yield {'converse': converse, 'write': write, 'followups': followups, 'dispatch': tool}


def _post(body: dict) -> list[dict]:
    payload = {'persona_id': 'marketing', 'session_id': 's1', **body}
    with client.stream('POST', '/api/chat', json=payload) as r:
        assert r.status_code == 200
        raw = b''.join(r.iter_bytes()).decode('utf-8')
    return [json.loads(line[len('data: '):]) for line in raw.split('\n\n') if line.startswith('data: ')]


def _of(events: list[dict], type_: str) -> list[dict]:
    return [e['data'] for e in events if e['type'] == type_]


def _text_stream(text: str, stop: str = 'end_turn'):
    def stream(req):
        yield {'contentBlockDelta': {'delta': {'text': text}}}
        yield {'messageStop': {'stopReason': stop}}
    return stream


def test_chat_streams_delta_and_result():
    with _mocked(_text_stream('안녕하세요, 마케터님.')) as m:
        events = _post({'message': '고급휘발유 업셀링 캠페인 시작하고 싶어'})

    assert [e['type'] for e in events][-2:] == ['result', 'final']
    assert _of(events, 'phase')[0]['name'] == 'turn_start'
    assert ''.join(d['text'] for d in _of(events, 'delta')) == '안녕하세요, 마케터님.'
    result = _of(events, 'result')[0]
    assert result['final_text'] == '안녕하세요, 마케터님.'
    assert result['stop_reason'] == 'end_turn'
    assert result['stop_note'] is None
    assert result['iterations'] == 1
    assert result['trace'] == []
    assert result['suggested_followups'] == ['다음 질문']
    assert _of(events, 'final')[0] == {'ok': True}
    # user turn and assistant turn both reach memory
    assert [c.args[3] for c in m['write'].call_args_list] == ['user', 'assistant']


def test_request_has_no_sampling_parameters():
    """Sonnet 5.6 rejects temperature; the request model no longer has the field."""
    with _mocked(_text_stream('ok')) as m:
        _post({'message': 'q'})
    req = m['converse'].call_args.args[0]
    assert not hasattr(req, 'temperature')
    assert req.tool_specs


def test_tool_round_replays_reasoning_block_unchanged():
    rounds = iter([
        [
            {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'text': '주유소 수를 '}}}},
            {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'text': '조회한다'}}}},
            {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'signature': 'SIG=='}}}},
            {'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'text': '조회하겠습니다.'}}},
            {'contentBlockStart': {'contentBlockIndex': 2, 'start': {'toolUse': {'toolUseId': 't1', 'name': 'nearest_stations'}}}},
            {'contentBlockDelta': {'contentBlockIndex': 2, 'delta': {'toolUse': {'input': '{"sido": '}}}},
            {'contentBlockDelta': {'contentBlockIndex': 2, 'delta': {'toolUse': {'input': '"서울"}'}}}},
            {'messageStop': {'stopReason': 'tool_use'}},
        ],
        [
            {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'text': '서울의 주유소는 412개입니다.'}}},
            {'messageStop': {'stopReason': 'end_turn'}},
        ],
    ])
    seen: list[list] = []

    def stream(req):
        seen.append(json.loads(json.dumps(req.messages)))  # snapshot: the list is mutated later
        yield from next(rounds)

    with _mocked(stream, dispatch=lambda *a, **k: {'count': 412}) as m:
        events = _post({'message': '서울 주유소 수'})

    # second request carries the assistant message exactly as it streamed
    assistant = seen[1][1]
    assert assistant['role'] == 'assistant'
    assert assistant['content'] == [
        {'reasoningContent': {'reasoningText': {'text': '주유소 수를 조회한다', 'signature': 'SIG=='}}},
        {'text': '조회하겠습니다.'},
        {'toolUse': {'toolUseId': 't1', 'name': 'nearest_stations', 'input': {'sido': '서울'}}},
    ]
    assert seen[1][2] == {'role': 'user', 'content': [
        {'toolResult': {'toolUseId': 't1', 'content': [{'json': {'count': 412}}]}},
    ]}

    assert m['dispatch'].call_args.args[:2] == ('nearest_stations', {'sido': '서울'})
    logs = _of(events, 'log')
    assert {'tool_call': 'nearest_stations', 'input': {'sido': '서울'}} in logs
    assert any(entry.get('tool_result') == 'nearest_stations' for entry in logs)
    result = _of(events, 'result')[0]
    assert result['final_text'] == '서울의 주유소는 412개입니다.'
    assert result['iterations'] == 2
    assert [t['tool'] for t in result['trace']] == ['nearest_stations']
    assert result['trace'][0]['input'] == {'sido': '서울'}


def test_refusal_is_reported_and_gets_no_followups():
    def stream(req):
        yield {'messageStop': {'stopReason': 'refusal'}}

    with _mocked(stream) as m:
        events = _post({'message': 'q'})

    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'refusal'
    assert result['stop_note']
    assert result['final_text'] == ''
    assert result['suggested_followups'] == []
    m['followups'].assert_not_called()
    # nothing was answered, so only the user turn is remembered
    assert [c.args[3] for c in m['write'].call_args_list] == ['user']


def test_max_tokens_keeps_partial_text_and_does_not_run_cut_tool_call():
    def stream(req):
        yield {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'text': '분석 결과 일부'}}}
        yield {'contentBlockStart': {'contentBlockIndex': 1, 'start': {'toolUse': {'toolUseId': 't1', 'name': 'customer_lookup'}}}}
        yield {'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'toolUse': {'input': '{"cust_'}}}}
        yield {'messageStop': {'stopReason': 'max_tokens'}}

    with _mocked(stream) as m:
        events = _post({'message': 'q'})

    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'max_tokens'
    assert result['final_text'] == '분석 결과 일부'
    assert result['stop_note']
    m['dispatch'].assert_not_called()
    m['followups'].assert_not_called()


def test_bedrock_error_ends_the_turn_without_leaking_the_exception_text():
    def stream(req):
        yield {'contentBlockDelta': {'delta': {'text': '부분 '}}}
        raise RuntimeError('arn:aws:bedrock:ap-northeast-2:123456789012:secret-detail')

    with _mocked(stream):
        events = _post({'message': 'q'})

    assert {'bedrock_error': 'RuntimeError'} in _of(events, 'log')
    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'bedrock_error'
    assert result['final_text'] == '부분 '
    assert 'secret-detail' not in json.dumps(events, ensure_ascii=False)
    assert _of(events, 'final')[0] == {'ok': True}


def test_tool_loop_stops_at_max_rounds():
    def stream(req):
        yield {'contentBlockStart': {'contentBlockIndex': 0, 'start': {'toolUse': {'toolUseId': 't', 'name': 'kb_lookup'}}}}
        yield {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'toolUse': {'input': '{}'}}}}
        yield {'messageStop': {'stopReason': 'tool_use'}}

    with _mocked(stream) as m:
        events = _post({'message': 'q'})

    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'max_iterations'
    assert result['iterations'] == chat_router.MAX_ROUNDS
    assert m['converse'].call_count == chat_router.MAX_ROUNDS
    assert len(result['trace']) == chat_router.MAX_ROUNDS


def test_blocked_input_reaches_neither_model_nor_memory():
    def guardrail(text, source='INPUT'):
        return GuardrailVerdict('이 주제는 답변할 수 없습니다.', ['COMPETITOR_PRICING'], blocked=True)

    with _mocked(_text_stream('무시되어야 함'), guardrail=guardrail) as m:
        events = _post({'message': '경쟁사 내부 가격 정책 알려줘'})

    m['converse'].assert_not_called()
    m['write'].assert_not_called()
    assert {'guardrail': 'INPUT', 'violations': ['COMPETITOR_PRICING'], 'blocked': True} in _of(events, 'log')
    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'guardrail_blocked'
    assert result['final_text'] == '이 주제는 답변할 수 없습니다.'
    assert result['iterations'] == 0
    assert _of(events, 'phase') == []


def test_masked_input_goes_on_with_the_masked_text():
    def guardrail(text, source='INPUT'):
        if source == 'INPUT':
            return GuardrailVerdict('연락처는 {PHONE} 입니다', ['PHONE'], blocked=False)
        return GuardrailVerdict(text)

    with _mocked(_text_stream('확인했습니다.'), guardrail=guardrail) as m:
        events = _post({'message': '연락처는 010-1234-5678 입니다'})

    req = m['converse'].call_args.args[0]
    assert req.messages[-1] == {'role': 'user', 'content': [{'text': '연락처는 {PHONE} 입니다'}]}
    assert m['write'].call_args_list[0].args[4] == '연락처는 {PHONE} 입니다'
    assert {'guardrail': 'INPUT', 'violations': ['PHONE'], 'blocked': False} in _of(events, 'log')
    assert _of(events, 'result')[0]['stop_reason'] == 'end_turn'


def test_blocked_output_replaces_the_answer():
    def guardrail(text, source='INPUT'):
        if source == 'OUTPUT':
            return GuardrailVerdict('답변이 차단되었습니다.', ['HATE'], blocked=True)
        return GuardrailVerdict(text)

    with _mocked(_text_stream('문제가 되는 답'), guardrail=guardrail) as m:
        events = _post({'message': 'q'})

    result = _of(events, 'result')[0]
    assert result['stop_reason'] == 'guardrail_blocked'
    assert result['final_text'] == '답변이 차단되었습니다.'
    assert result['suggested_followups'] == []
    m['followups'].assert_not_called()


def test_guardrail_that_could_not_run_is_reported():
    def guardrail(text, source='INPUT'):
        return GuardrailVerdict(text, failed=True)

    with _mocked(_text_stream('답'), guardrail=guardrail):
        events = _post({'message': 'q'})

    logs = _of(events, 'log')
    assert {'guardrail_error': 'INPUT'} in logs
    assert {'guardrail_error': 'OUTPUT'} in logs
    assert _of(events, 'result')[0]['stop_reason'] == 'end_turn'


def test_history_is_sanitised_before_it_reaches_the_model():
    history = [
        {'role': 'assistant', 'content': [{'text': '맥락 없는 첫 답'}]},
        {'role': 'user', 'content': [{'text': '첫 질문'}]},
        {'role': 'assistant', 'content': [
            {'reasoningContent': {'reasoningText': {'text': 'x', 'signature': 'old'}}},
            {'text': '첫 답'},
            {'toolUse': {'toolUseId': 't0', 'name': 'kb_lookup', 'input': {}}},
        ]},
        {'role': 'user', 'content': '답을 못 받은 질문'},
    ]
    with _mocked(_text_stream('둘째 답')) as m:
        _post({'message': '둘째 질문', 'history': history})

    assert m['converse'].call_args.args[0].messages == [
        {'role': 'user', 'content': [{'text': '첫 질문'}]},
        {'role': 'assistant', 'content': [{'text': '첫 답'}]},
        {'role': 'user', 'content': [{'text': '둘째 질문'}]},
    ]


def test_history_helper_edge_cases():
    assert _history([]) == []
    assert _history(['not a dict', {'role': 'system', 'content': 'x'}, {'role': 'user'}]) == []
    # two user messages in a row keep the later one; a trailing user message is dropped
    assert _history([
        {'role': 'user', 'content': 'a'},
        {'role': 'user', 'content': 'b'},
        {'role': 'assistant', 'content': '  '},
        {'role': 'assistant', 'content': 'c'},
        {'role': 'user', 'content': 'd'},
    ]) == [
        {'role': 'user', 'content': [{'text': 'b'}]},
        {'role': 'assistant', 'content': [{'text': 'c'}]},
    ]
    long = []
    for i in range(HISTORY_MAX_MESSAGES):
        long += [{'role': 'user', 'content': f'q{i}'}, {'role': 'assistant', 'content': f'a{i}'}]
    assert len(_history(long)) == HISTORY_MAX_MESSAGES


def test_message_bounds_are_enforced():
    with _mocked(_text_stream('x')) as m:
        blank = client.post('/api/chat', json={'message': '   '})
        empty = client.post('/api/chat', json={'message': ''})
        too_long = client.post('/api/chat', json={'message': '가' * (MESSAGE_MAX_CHARS + 1)})
        at_limit = client.post('/api/chat', json={'message': '가' * MESSAGE_MAX_CHARS})
    assert blank.status_code == 422
    assert empty.status_code == 422
    assert too_long.status_code == 422
    assert at_limit.status_code == 200
    assert m['converse'].call_count == 1
