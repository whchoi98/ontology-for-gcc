"""api/services/cluster_pipeline.py — cluster labels read from the model's answer.

The labels are written to the Cluster nodes when write-back is on, so a
preamble or an echoed number must not become a label.
"""
from __future__ import annotations
from unittest.mock import patch

from api.services import cluster_pipeline as cp


def test_numbered_lines_become_labels_in_cluster_order():
    text = '1. 수도권 VIP 충성\n2. 지방 휴면\n3. 고급휘발유 전문\n4. 예비 4\n5. 신규 유입\n6. 가격 민감'
    assert cp.parse_cluster_labels(text) == [
        '수도권 VIP 충성', '지방 휴면', '고급휘발유 전문', '예비 4', '신규 유입', '가격 민감',
    ]


def test_preamble_markdown_and_echoed_numbers_are_not_labels():
    text = (
        '**분석 요약:**\n'
        '\n'
        '1.27, 0.4 처럼 값이 낮은 군집이 있습니다.\n'
        '**1. 수도권 VIP 충성**\n'
        '2) 지방 휴면\n'
        '3.고급휘발유 전문\n'
        '이상입니다.\n'
    )
    assert cp.parse_cluster_labels(text) == [
        '수도권 VIP 충성', '지방 휴면', '고급휘발유 전문', '예비 4', '예비 5', '예비 6',
    ]


def test_out_of_range_and_repeated_numbers_are_ignored():
    text = '0. 없음\n7. 없음\n2. 첫 번째\n2. 두 번째'
    assert cp.parse_cluster_labels(text) == ['예비 1', '첫 번째', '예비 3', '예비 4', '예비 5', '예비 6']


def test_a_long_label_is_cut():
    label = cp.parse_cluster_labels('1. ' + '가' * 100)[0]
    assert len(label) == cp.LABEL_MAX_CHARS


def test_llm_label_clusters_parses_the_answer_text():
    answer = {'output': {'message': {'content': [
        {'reasoningContent': {'reasoningText': {'text': '…', 'signature': 's'}}},
        {'text': '라벨은 다음과 같습니다.\n1. A군\n2. B군\n3. C군\n4. D군\n5. E군\n6. F군'},
    ]}}, 'stopReason': 'end_turn'}
    with patch('api.services.cluster_pipeline.converse', return_value=answer):
        assert cp.llm_label_clusters([[0.0] * 6] * 6) == ['A군', 'B군', 'C군', 'D군', 'E군', 'F군']


def test_llm_label_clusters_returns_nothing_when_the_model_call_fails():
    with patch('api.services.cluster_pipeline.converse', side_effect=RuntimeError('throttled')):
        assert cp.llm_label_clusters([[0.0] * 6] * 6) == []
