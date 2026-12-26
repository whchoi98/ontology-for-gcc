"""Plan 3.1.1 — TDD for api/services/bedrock.py."""
from __future__ import annotations
from unittest.mock import patch, MagicMock
from api.services.bedrock import converse, embed, rerank, ConverseRequest


def test_converse_basic():
    fake = {'output': {'message': {'role': 'assistant', 'content': [{'text': 'hi'}]}}}
    with patch('api.services.bedrock._client') as mc:
        mc.return_value.converse.return_value = fake
        out = converse(ConverseRequest(
            system='You are an analyst.',
            messages=[{'role': 'user', 'content': [{'text': 'hello'}]}],
        ))
        assert out['output']['message']['content'][0]['text'] == 'hi'


def test_embed_returns_1024_vector():
    payload = b'{"embeddings": [{"float": [' + b','.join([b'0.0'] * 1024) + b']}]}'
    with patch('api.services.bedrock._client') as mc:
        mc.return_value.invoke_model.return_value = {
            'body': MagicMock(read=lambda: payload),
        }
        v = embed(['hello'])
        assert len(v) == 1 and len(v[0]) == 1024


def test_rerank_falls_back_to_input_order_on_error(monkeypatch):
    from api.config import settings
    monkeypatch.delenv('BEDROCK_RERANKER_INFERENCE_PROFILE_ARN', raising=False)
    monkeypatch.setattr(settings, 'rerank_model', 'cohere.rerank-v3-5:0')
    docs = [{'text': 'a'}, {'text': 'b'}, {'text': 'c'}]
    with patch('api.services.bedrock._client') as mc:
        mc.return_value.invoke_model.side_effect = Exception('rerank down')
        out = rerank('query', docs)
        assert [d['text'] for d in out] == ['a', 'b', 'c']
        mc.return_value.invoke_model.assert_called_once()


def test_rerank_without_a_configured_model_makes_no_call(monkeypatch):
    from api.config import settings
    monkeypatch.delenv('BEDROCK_RERANKER_INFERENCE_PROFILE_ARN', raising=False)
    monkeypatch.setattr(settings, 'rerank_model', '')
    docs = [{'text': 'a'}, {'text': 'b'}, {'text': 'c'}]
    with patch('api.services.bedrock._client') as mc:
        out = rerank('query', docs, top_k=2)
        assert [d['text'] for d in out] == ['a', 'b']
        mc.assert_not_called()


def test_rerank_orders_by_relevance_when_configured(monkeypatch):
    from api.config import settings
    monkeypatch.delenv('BEDROCK_RERANKER_INFERENCE_PROFILE_ARN', raising=False)
    monkeypatch.setattr(settings, 'rerank_model', 'cohere.rerank-v3-5:0')
    docs = [{'text': 'a'}, {'text': 'b'}, {'text': 'c'}]
    payload = b'{"results": [{"index": 0, "relevance_score": 0.1}, {"index": 2, "relevance_score": 0.9}]}'
    with patch('api.services.bedrock._client') as mc:
        mc.return_value.invoke_model.return_value = {'body': MagicMock(read=lambda: payload)}
        out = rerank('query', docs, top_k=2)
        assert [d['text'] for d in out] == ['c', 'a']


# ---- Claude Sonnet 5.6 request and response shape (ADR-0023) ----------------

from api.services import bedrock as bedrock_mod
from api.services.bedrock import (
    StreamedMessage, _kwargs, stop_note, stream_text, text_of,
)

_MSG = [{'role': 'user', 'content': [{'text': 'q'}]}]


def test_request_carries_no_sampling_parameters():
    kw = _kwargs(ConverseRequest(system='s', messages=_MSG, max_tokens=1024))
    assert kw['inferenceConfig'] == {'maxTokens': 1024}
    assert 'temperature' not in ConverseRequest.model_fields


def test_effort_is_sent_as_output_config():
    # The uppercase names on Settings are read-only properties; patch the fields.
    sonnet = 'global.anthropic.claude-sonnet-5-6'
    with patch.object(bedrock_mod.settings, 'sonnet_effort', 'low'):
        default = _kwargs(ConverseRequest(system='s', messages=_MSG, model_id=sonnet))
        override = _kwargs(ConverseRequest(system='s', messages=_MSG, model_id=sonnet, effort='high'))
    with patch.object(bedrock_mod.settings, 'sonnet_effort', ''):
        model_default = _kwargs(ConverseRequest(system='s', messages=_MSG, model_id=sonnet))
    assert default['modelId'] == 'global.anthropic.claude-sonnet-5-6'
    assert default['additionalModelRequestFields'] == {'output_config': {'effort': 'low'}}
    assert override['additionalModelRequestFields'] == {'output_config': {'effort': 'high'}}
    # empty effort = the model's own default: the field is not sent
    assert 'additionalModelRequestFields' not in model_default


def test_chat_model_defaults_to_sonnet_5_6(monkeypatch):
    import os
    monkeypatch.delenv('BEDROCK_CHAT_MODEL_ID', raising=False)
    assert bedrock_mod.settings.BEDROCK_CHAT_MODEL_ID == bedrock_mod.settings.sonnet_model
    if 'GCC_SONNET_MODEL_ID' not in os.environ:
        assert bedrock_mod.settings.sonnet_model == 'global.anthropic.claude-sonnet-5-6'


def test_effort_is_left_out_for_models_that_reject_it():
    kw = _kwargs(ConverseRequest(
        system='s', messages=_MSG, model_id='global.anthropic.claude-haiku-4-5-20251001-v1:0',
    ))
    assert 'additionalModelRequestFields' not in kw


def test_effort_is_sent_to_haiku_5_5():
    kw = _kwargs(ConverseRequest(
        system='s', messages=_MSG, model_id='global.anthropic.claude-haiku-5-5', effort='low',
    ))
    assert kw['additionalModelRequestFields'] == {'output_config': {'effort': 'low'}}


def test_tool_specs_become_tool_config():
    specs = [{'toolSpec': {'name': 't', 'description': 'd', 'inputSchema': {'json': {'type': 'object'}}}}]
    # No `toolChoice`: Sonnet 5.6 answers a forced tool with a 400.
    assert _kwargs(ConverseRequest(system='s', messages=_MSG, tool_specs=specs))['toolConfig'] == {'tools': specs}
    assert 'toolConfig' not in _kwargs(ConverseRequest(system='s', messages=_MSG))


def test_text_of_skips_a_leading_reasoning_block():
    resp = {'output': {'message': {'content': [
        {'reasoningContent': {'reasoningText': {'text': 'thinking', 'signature': 's'}}},
        {'text': '첫 문장. '},
        {'text': '둘째 문장.'},
    ]}}}
    assert text_of(resp) == '첫 문장. 둘째 문장.'


def test_text_of_is_empty_for_a_response_without_text():
    assert text_of({'output': {'message': {'content': []}}, 'stopReason': 'refusal'}) == ''
    assert text_of({}) == ''
    assert text_of(None) == ''


def test_stop_note_only_for_abnormal_stops():
    for normal in (None, 'end_turn', 'stop_sequence', 'tool_use'):
        assert stop_note(normal) is None
    for abnormal in ('max_tokens', 'refusal', 'guardrail_blocked', 'max_iterations', 'bedrock_error',
                     'model_context_window_exceeded', 'something_new'):
        assert stop_note(abnormal)


def test_streamed_message_rebuilds_blocks_in_stream_order():
    msg = StreamedMessage()
    chunks = [msg.feed(ev) for ev in [
        {'messageStart': {'role': 'assistant'}},
        {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'text': 'a'}}}},
        {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'text': 'b'}}}},
        {'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'signature': 'SIG'}}}},
        {'contentBlockStop': {'contentBlockIndex': 0}},
        {'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'text': '먼저 '}}},
        {'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'text': '조회합니다'}}},
        {'contentBlockStart': {'contentBlockIndex': 2, 'start': {'toolUse': {'toolUseId': 't1', 'name': 'kb_lookup'}}}},
        {'contentBlockDelta': {'contentBlockIndex': 2, 'delta': {'toolUse': {'input': '{"q":'}}}},
        {'contentBlockDelta': {'contentBlockIndex': 2, 'delta': {'toolUse': {'input': ' "x"}'}}}},
        {'contentBlockStart': {'contentBlockIndex': 3, 'start': {'toolUse': {'toolUseId': 't2', 'name': 'memory_recall'}}}},
        {'messageStop': {'stopReason': 'tool_use'}},
        {'metadata': {'usage': {}}},
    ]]
    assert [c for c in chunks if c] == ['먼저 ', '조회합니다']
    assert msg.stop_reason == 'tool_use'
    assert msg.text() == '먼저 조회합니다'
    assert msg.tool_uses() == [
        {'toolUseId': 't1', 'name': 'kb_lookup', 'input': {'q': 'x'}},
        {'toolUseId': 't2', 'name': 'memory_recall', 'input': {}},
    ]
    assert msg.content() == [
        {'reasoningContent': {'reasoningText': {'text': 'ab', 'signature': 'SIG'}}},
        {'text': '먼저 조회합니다'},
        {'toolUse': {'toolUseId': 't1', 'name': 'kb_lookup', 'input': {'q': 'x'}}},
        {'toolUse': {'toolUseId': 't2', 'name': 'memory_recall', 'input': {}}},
    ]


def test_installed_botocore_reads_and_sends_reasoning_blocks():
    """botocore 1.36 does not know `reasoningContent`: it drops the deltas (SDK_UNKNOWN_MEMBER),
    so the tool loop would replay the assistant message without its reasoning."""
    from botocore.session import get_session
    from botocore.validate import ParamValidator

    model = get_session().get_service_model('bedrock-runtime')
    assert 'reasoningContent' in model.shape_for('ContentBlockDelta').members
    replay = {'role': 'assistant', 'content': [
        {'reasoningContent': {'reasoningText': {'text': '', 'signature': 'SIG'}}},
        {'toolUse': {'toolUseId': 't1', 'name': 'kb_lookup', 'input': {}}},
    ]}
    report = ParamValidator().validate(replay, model.shape_for('Message'))
    assert not report.has_errors(), report.generate_report()


def test_streamed_message_keeps_redacted_reasoning_bytes():
    msg = StreamedMessage()
    msg.feed({'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'redactedContent': b'\x01\x02'}}}})
    msg.feed({'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'text': '답'}}})
    assert msg.content() == [
        {'reasoningContent': {'redactedContent': b'\x01\x02'}},
        {'text': '답'},
    ]


def test_streamed_message_drops_unsigned_reasoning_and_bad_tool_json():
    msg = StreamedMessage()
    msg.feed({'contentBlockDelta': {'contentBlockIndex': 0, 'delta': {'reasoningContent': {'text': 'cut short'}}}})
    msg.feed({'contentBlockStart': {'contentBlockIndex': 1, 'start': {'toolUse': {'toolUseId': 't1', 'name': 'kb_lookup'}}}})
    msg.feed({'contentBlockDelta': {'contentBlockIndex': 1, 'delta': {'toolUse': {'input': '{"q": '}}}})
    msg.feed({'messageStop': {'stopReason': 'max_tokens'}})
    # a reasoning block without its signature cannot be replayed
    assert msg.content() == [{'toolUse': {'toolUseId': 't1', 'name': 'kb_lookup', 'input': {}}}]
    assert msg.text() == ''


def test_stream_text_skips_reasoning_and_flags_a_cut_answer():
    def events(stop):
        return iter([
            {'contentBlockDelta': {'delta': {'reasoningContent': {'text': 'hidden'}}}},
            {'contentBlockDelta': {'delta': {'text': '요약 '}}},
            {'contentBlockDelta': {'delta': {'text': '본문'}}},
            {'messageStop': {'stopReason': stop}},
        ])

    req = ConverseRequest(system='s', messages=_MSG)
    with patch('api.services.bedrock.converse_stream', side_effect=lambda r: events('end_turn')):
        assert list(stream_text(req)) == ['요약 ', '본문']
    with patch('api.services.bedrock.converse_stream', side_effect=lambda r: events('max_tokens')):
        out = list(stream_text(req))
    assert out[:2] == ['요약 ', '본문']
    assert stop_note('max_tokens') in out[2]
    assert 'hidden' not in ''.join(out)
