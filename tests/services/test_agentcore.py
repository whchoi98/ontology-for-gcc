"""api/services/agentcore.py — AgentCore Memory wrapper and the tools that depend on it."""
from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from api.config import provisioned, settings
from api.services import agent, agentcore, code_interpreter
from api.services.agentcore import recall, write_event
from api.services.tools import kb_lookup, memory_recall


@pytest.fixture(autouse=True)
def _fresh():
    agentcore.reset()
    yield
    agentcore.reset()


def test_recall_returns_empty_when_no_memory_id():
    assert recall('', 'marketing', 's1', 'q') == []


def test_write_event_no_op_when_no_memory_id():
    with patch('api.services.agentcore._client') as client:
        write_event('', 'marketing', 's1', 'user', 'hi')
    client.assert_not_called()


@pytest.mark.parametrize('value, expected', [
    ('pending-agentcore-memory-id', ''), ('PLACEHOLDER-KB-ID', ''), ('  ', ''), ('', ''),
    ('mem-0123456789', 'mem-0123456789'), ('KB12345678', 'KB12345678'),
])
def test_a_placeholder_is_not_an_id(value, expected):
    assert provisioned(value) == expected


def test_write_event_sends_the_data_plane_shape():
    client = MagicMock()
    with patch('api.services.agentcore._client', return_value=client):
        write_event('mem-1', 'marketing', 's1', 'assistant', '답변', cust_id='c-9')
    kwargs = client.create_event.call_args.kwargs
    assert (kwargs['memoryId'], kwargs['actorId'], kwargs['sessionId']) == ('mem-1', 'c-9', 's1')
    assert kwargs['eventTimestamp'].tzinfo is not None
    assert kwargs['payload'] == [{'conversational': {'role': 'ASSISTANT', 'content': {'text': '답변'}}}]


def test_recall_reads_the_record_summaries():
    client = MagicMock()
    client.retrieve_memory_records.return_value = {'memoryRecordSummaries': [
        {'memoryRecordId': 'r1', 'content': {'text': '지난 캠페인 요약'}},
    ]}
    with patch('api.services.agentcore._client', return_value=client):
        out = recall('mem-1', 'marketing', 's1', '지난번', cust_id=None, limit=3)
    assert out == [{'text': '지난 캠페인 요약'}]
    assert client.retrieve_memory_records.call_args.kwargs == {
        'memoryId': 'mem-1', 'namespace': '/long/marketing/anon',
        'searchCriteria': {'searchQuery': '지난번', 'topK': 3},
    }


def test_the_request_shapes_are_the_services(monkeypatch):
    """The two calls against the service model of the installed botocore, when it
    has the service (the image's pinned boto3 does not)."""
    boto3 = pytest.importorskip('boto3')
    from botocore.exceptions import UnknownServiceError
    from botocore.stub import Stubber
    import datetime as dt
    try:
        real = boto3.client('bedrock-agentcore', region_name='ap-northeast-2',
                            aws_access_key_id='x', aws_secret_access_key='x')
    except UnknownServiceError:
        pytest.skip('this botocore has no bedrock-agentcore model')
    now = dt.datetime(2026, 12, 15, tzinfo=dt.timezone.utc)
    with Stubber(real) as stub, patch('api.services.agentcore._client', return_value=real):
        stub.add_response('create_event', {'event': {
            'memoryId': 'mem-0123456789', 'actorId': 'anon', 'sessionId': 's1', 'eventId': 'e1',
            'eventTimestamp': now, 'payload': []}})
        stub.add_response('retrieve_memory_records', {'memoryRecordSummaries': [{
            'memoryRecordId': 'r' * 40, 'content': {'text': 't'}, 'memoryStrategyId': 'st',
            'namespaces': ['/long/marketing/anon'], 'createdAt': now}]})
        write_event('mem-0123456789', 'marketing', 's1', 'user', 'hi')
        assert recall('mem-0123456789', 'marketing', 's1', 'q') == [{'text': 't'}]
        stub.assert_no_pending_responses()
    assert agentcore.unavailable_reason('mem-0123456789') is None  # neither call was refused


def test_the_first_failure_turns_memory_off_and_is_logged_once(caplog):
    client = MagicMock()
    client.create_event.side_effect = RuntimeError('arn:aws:bedrock-agentcore:...:memory/mem-1 denied')
    with patch('api.services.agentcore._client', return_value=client), \
         caplog.at_level('WARNING', logger='gcc.agentcore'):
        write_event('mem-1', 'marketing', 's1', 'user', 'a')
        write_event('mem-1', 'marketing', 's1', 'user', 'b')
        assert recall('mem-1', 'marketing', 's1', 'q') == []
    assert client.create_event.call_count == 1  # not once per message
    client.retrieve_memory_records.assert_not_called()
    assert agentcore.unavailable_reason('mem-1') == 'RuntimeError'
    assert len(caplog.records) == 1
    assert 'arn:aws' not in caplog.text


def test_a_boto3_without_the_service_turns_memory_off():
    with patch('api.services.agentcore._client', side_effect=Exception('Unknown service')):
        assert recall('mem-1', 'marketing', 's1', 'q') == []
    assert agentcore.unavailable_reason('mem-1') == 'Exception'


# ─── the tools the model is offered ─────────────────────────────────────────


def test_tools_without_a_store_are_not_offered(monkeypatch):
    monkeypatch.setenv('AGENTCORE_MEMORY_ID', 'pending-agentcore-memory-id')
    monkeypatch.setattr(settings, 'bedrock_kb_id', 'PLACEHOLDER-KB-ID')
    names = [t['toolSpec']['name'] for t in agent.available_tool_specs()]
    assert 'memory_recall' not in names and 'kb_lookup' not in names
    assert len(names) == 8
    assert len(agent.TOOL_SPECS) == 10  # the registry stays whole


def test_tools_with_a_store_are_offered(monkeypatch):
    monkeypatch.setenv('AGENTCORE_MEMORY_ID', 'mem-1')
    monkeypatch.setattr(settings, 'bedrock_kb_id', 'KB12345678')
    assert agent.available_tool_specs() == agent.TOOL_SPECS


def test_memory_recall_says_the_store_is_not_there(monkeypatch):
    monkeypatch.setenv('AGENTCORE_MEMORY_ID', 'pending-agentcore-memory-id')
    out = memory_recall.run({'query': '지난번'}, persona_id='marketing', session_id='s1', cust_id=None)
    assert out == {'recalled': [], 'unavailable': 'not_configured'}


def test_kb_lookup_says_the_store_is_not_there(monkeypatch):
    monkeypatch.setattr(settings, 'bedrock_kb_id', 'PLACEHOLDER-KB-ID')
    with patch('api.services.tools.kb_lookup._agent') as kb:
        out = kb_lookup.run({'query': '약관'}, persona_id='crm', session_id='s1', cust_id=None)
    kb.assert_not_called()
    assert out == {'snippets': [], 'unavailable': 'not_configured'}


# ─── the sandbox ────────────────────────────────────────────────────────────


def test_the_sandbox_says_it_was_not_called():
    out = code_interpreter.execute("print('hi')")
    assert out['images'] == [] and out['unavailable'] == 'not_connected'
    assert code_interpreter.unavailable_reason() == 'not_connected'
