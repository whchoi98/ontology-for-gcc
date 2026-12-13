"""api/services/guardrails.py — reading an ApplyGuardrail response."""
from __future__ import annotations
from unittest.mock import patch

from api.services import guardrails
from api.services.guardrails import GuardrailVerdict, _findings, apply, check


def _resp(action='GUARDRAIL_INTERVENED', text='차단되었습니다', assessments=None):
    return {'action': action, 'outputs': [{'text': text}], 'assessments': assessments or []}


def _check(resp=None, error=None, text='질문', source='INPUT'):
    with patch.object(guardrails.settings, 'bedrock_guardrail_id', 'gr-test'), \
         patch('api.services.guardrails._client') as mc:
        if error:
            mc.return_value.apply_guardrail.side_effect = error
        else:
            mc.return_value.apply_guardrail.return_value = resp
        return check(text, source), mc.return_value.apply_guardrail


def test_findings_reads_topic_names():
    """The API names a denied topic in `name`; `topic` does not exist."""
    names, blocked = _findings([{'topicPolicy': {'topics': [
        {'name': 'COMPETITOR_PRICING', 'type': 'DENY', 'action': 'BLOCKED'},
    ]}}])
    assert names == ['COMPETITOR_PRICING']
    assert blocked is True


def test_findings_masking_is_a_finding_but_not_a_block():
    names, blocked = _findings([{'sensitiveInformationPolicy': {
        'piiEntities': [{'type': 'PHONE', 'match': '010-1234-5678', 'action': 'ANONYMIZED'}],
        'regexes': [{'name': 'cust_id', 'match': 'C000123', 'action': 'ANONYMIZED'}],
    }}])
    assert names == ['PHONE', 'cust_id']
    assert blocked is False


def test_findings_collects_every_policy_once_and_skips_no_action():
    names, blocked = _findings([
        {
            'contentPolicy': {'filters': [
                {'type': 'HATE', 'confidence': 'HIGH', 'action': 'BLOCKED'},
                {'type': 'INSULTS', 'confidence': 'LOW', 'action': 'NONE'},
            ]},
            'wordPolicy': {
                'customWords': [{'match': 'x', 'action': 'BLOCKED'}],
                'managedWordLists': [{'match': 'y', 'type': 'PROFANITY', 'action': 'BLOCKED'}],
            },
        },
        {'contentPolicy': {'filters': [{'type': 'HATE', 'action': 'BLOCKED'}]}},
    ])
    assert names == ['HATE', 'WORD_FILTER']
    assert blocked is True
    assert _findings([]) == ([], False)
    assert _findings(None) == ([], False)


def test_check_passes_text_through_when_nothing_intervened():
    verdict, call = _check(_resp(action='NONE'))
    assert verdict == GuardrailVerdict('질문')
    assert call.call_args.kwargs['source'] == 'INPUT'
    assert call.call_args.kwargs['guardrailIdentifier'] == 'gr-test'


def test_check_block_returns_the_guardrail_message():
    verdict, _ = _check(_resp(text='이 주제는 답할 수 없습니다', assessments=[
        {'topicPolicy': {'topics': [{'name': 'MEDICAL_ADVICE', 'action': 'BLOCKED'}]}},
    ]))
    assert verdict.text == '이 주제는 답할 수 없습니다'
    assert verdict.violations == ['MEDICAL_ADVICE']
    assert verdict.blocked is True
    assert verdict.failed is False


def test_check_masking_carries_the_masked_text_on():
    verdict, _ = _check(_resp(text='연락처 {PHONE}', assessments=[
        {'sensitiveInformationPolicy': {'piiEntities': [{'type': 'PHONE', 'action': 'ANONYMIZED'}]}},
    ]), text='연락처 010-1234-5678')
    assert verdict.text == '연락처 {PHONE}'
    assert verdict.violations == ['PHONE']
    assert verdict.blocked is False


def test_check_intervention_without_a_readable_finding_is_a_block():
    verdict, _ = _check(_resp(text='차단', assessments=[{}]))
    assert verdict.violations == ['unknown']
    assert verdict.blocked is True


def test_check_fails_open_and_says_so():
    verdict, _ = _check(error=RuntimeError('throttled'))
    assert verdict.text == '질문'
    assert verdict.violations == []
    assert verdict.blocked is False
    assert verdict.failed is True


def test_check_skips_the_call_without_a_guardrail_or_text():
    with patch.object(guardrails.settings, 'bedrock_guardrail_id', ''), \
         patch('api.services.guardrails._client') as mc:
        assert check('질문') == GuardrailVerdict('질문')
        mc.assert_not_called()
    with patch.object(guardrails.settings, 'bedrock_guardrail_id', 'gr-test'), \
         patch('api.services.guardrails._client') as mc:
        assert check('   ') == GuardrailVerdict('   ')
        mc.assert_not_called()


def test_apply_is_check_as_a_tuple():
    with patch('api.services.guardrails.check', return_value=GuardrailVerdict('t', ['HATE'], blocked=True)):
        assert apply('x', 'OUTPUT') == ('t', ['HATE'])
